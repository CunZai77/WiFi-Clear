(() => {
    'use strict';
    const el = id => document.getElementById(id);
    const notice = text => window.onNativeError?.(text);
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const luci = window.parent.L;
    document.documentElement.classList.toggle('router-embedded', window.self !== window.top);
    const home = '/cgi-bin/luci/admin/services/wificlear';
    if (!luci?.env?.sessionid) {
        if (window === window.parent) location.replace(home);
        return;
    }
    let stopped = false;

    async function request(action, fields = {}, signal) {
        const {sessionid, token} = luci.env;
        const response = await fetch('/cgi-bin/wifi-clear', {
            method: 'POST', headers: {'Content-Type':'application/json'},
            body: JSON.stringify({...fields, action, sid:sessionid, token}),
            signal, cache:'no-store', redirect:'error'
        });
        if (response.status === 403) {
            stopped = true;
            el('router-note').textContent = '请重新登录 LuCI 管理员账号';
        }
        const result = await response.json();
        if (!response.ok || result.error) throw Error(result.error || '路由器请求失败');
        return result;
    }

    let vendors;
    async function loadVendors() {
        const table = new Map();
        const response = await fetch('oui.tsv');
        if (!response.ok) throw Error('厂商表读取失败');
        for (const line of (await response.text()).split(/\r?\n/)) {
            if (!line || line.startsWith('#')) continue;
            const [name, prefixes] = line.split('\t');
            for (const p of prefixes.split(' ')) table.set(p, name);
        }
        vendors = table;
    }
    function identity(mac) {
        const hex = (mac || '').replace(/[:-]/g, '').toUpperCase();
        const first = parseInt(hex.slice(0,2),16);
        const addressKind = first & 1 ? 'multicast' : first & 2 ? 'local' : 'global';
        let manufacturer;
        if (addressKind === 'global' && vendors) {
            manufacturer = vendors.get(hex.slice(0,9)) || vendors.get(hex.slice(0,7)) || vendors.get(hex.slice(0,6));
        }
        return {manufacturer, addressKind, oui:hex.slice(0,6).match(/../g)?.join('-')};
    }

    let state, device, station, scanTime = 0, networks = [], scanning = false, fetching = false;
    let job, roam, generation = 0, connection = {};
    function options(select, items, selected) {
        const signature = JSON.stringify(items);
        if (select.dataset.items !== signature) {
            select.replaceChildren(...items.map(([id,name]) => new Option(name,id)));
            select.dataset.items = signature;
        }
        select.value = selected || '';
        select.disabled = items.length < 2 || !!roam || scanning;
    }
    function resetScan() {
        networks = [];
        scanTime = 0;
    }
    function publish() {
        if (!state) return;
        const radios = state.radios.filter(r => r.active && r.frequency && (r.ssid || r.clients.length));
        const follow = station && state.radios.find(r => r.clients.some(c => c.mac === station));
        const radio = follow || radios.find(r => r.dev === device) || radios.find(r => r.clients.length) || radios[0];
        if (radio?.dev !== device) resetScan();
        device = radio?.dev;
        if (station === undefined && radio?.clients.length) station = radio.clients[0].mac;
        const client = radio?.clients.find(c => c.mac === station);
        const links = radios.map(r => [r.dev, [r.dev,r.ssid,WifiCore.band(r.frequency)?WifiCore.band(r.frequency)+' GHz':''].filter(Boolean).join(' · ')]);
        const clients = (radio?.clients || []).map(c => [c.mac, (c.name ? c.name+' · ':'')+c.mac.toUpperCase()]);
        if (station && !client) clients.push([station,'离线 · …'+station.slice(-8).toUpperCase()]);
        options(el('router-radio'),links.length ? links : [['','无活动无线接口']],device);
        const tabs = el('router-radio-tabs');
        const signature = JSON.stringify([links,radios.map(r=>r.channel),device,!!roam,scanning]);
        if (tabs.dataset.signature !== signature) {
            tabs.dataset.signature = signature;
            tabs.replaceChildren(...radios.map(r=>{
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'range-pill'+(r.dev===device?' active':'');
                button.setAttribute('aria-pressed',String(r.dev===device));
                button.disabled = !!roam || scanning;
                const title = document.createElement('b'), detail = document.createElement('small');
                const band = WifiCore.band(r.frequency);
                title.textContent = (band ? band+' GHz' : r.frequency+' MHz')+' · 信道 '+(r.channel || '—');
                detail.textContent = [r.dev,r.ssid].filter(Boolean).join(' · ');
                button.append(title,detail);
                button.onclick = ()=>select('router-radio',r.dev);
                return button;
            }));
        }
        options(el('router-station'),[['','仅看接入点'],...clients],station);
        el('router-station').parentElement.hidden = !radio;
        el('router-brand').textContent = state.model;
        el('router-note').textContent = radio ?
            (client ? '路由器接收的终端上行信号' : station ? '等待此终端重新关联' : '当前显示接入点参数') +
            ' · 信道 '+(radio.channel || '—')+(radio.width?' / '+radio.width+' MHz':'')+' · '+radio.clients.length+' 台关联'+
            (scanTime ? ' · 最近扫描 '+new Date(scanTime).toLocaleTimeString()+' · '+networks.length+' 个热点' : ' · 手动刷新可扫描附近网络') :
            '当前无活动无线接口，可使用有线诊断、终端列表和计算器';
        const facts = state.radios.flatMap(r => [
            [r.dev, r.active ? r.ssid || r.mode : '未启用', r.active && r.frequency ? r.frequency+' MHz' : '',
                r.active && r.txpower != null ? r.txpower+' dBm' : ''].filter(Boolean).join(' · '),
            ...r.clients.map(c => '  '+[c.name,c.mac.toUpperCase(), c.rssi!=null ? c.rssi+' dBm' : '',
                c.rxSpeed || c.txSpeed ? '收 / 发 '+(c.rxSpeed || '—')+' / '+(c.txSpeed || '—')+' Mbps' : ''].filter(Boolean).join(' · '))
        ]);
        const info = ['LAN  '+(state.lan || '—'), 'WAN  '+(state.wan ? '已连接':'未连接'),
            '网关  '+(state.gateway || '—'), 'DNS  '+(state.dns.join(' / ') || '—'), ...facts];
        el('router-facts').textContent = info.join('\n');
        const active = !!radio && (!station || !!client);
        connection = {
            connected:active, ssid:radio?.ssid || radio?.dev, bssid:radio?.bssid?.toLowerCase(), frequency:radio?.frequency,
            width:radio?.width,
            rssi:client?.rssi, rxSpeed:client?.rxSpeed, txSpeed:client?.txSpeed, linkSpeed:client?.rxSpeed,
            ip:state.lan, gateway:state.gateway, dns:state.dns, auth:radio?.auth, deviceModel:state.model,
            standard:({n:4,ac:5,ax:6,be:8})[radio?.phy], phy:radio?.phy ? '802.11'+radio.phy : '',
            ...identity(radio?.bssid)
        };
        document.documentElement.classList.toggle('router-no-radio', !radio);
        document.documentElement.classList.toggle('no-iperf', !state.iperf);
        document.documentElement.classList.toggle('no-curl', !state.curl);
        el('scan-button').hidden = !radio;
        // The radio went away: details of a scanned network no longer belong beside the empty page.
        const sheet = el('sheet');
        if (!radio && sheet?.open && sheet.classList.contains('wifi-detail-sheet')) sheet.close();
        window.onNativeData({
            platform:'router', permission:true, locationEnabled:true, wifiEnabled:!!radio,
            wired:!radio, wan:state.wan, iperf:state.iperf,curl:state.curl,
            adapter:{present:!!radio,name:device}, scanState:scanning?'scanning':'idle',
            networks:networks.map(n=>({...n, ...identity(n.bssid), ageMs:Date.now()-scanTime})),
            connection, sampleTime:Date.now()
        });
    }
    function select(id,value) {
        const picker=el(id);
        if (!picker.disabled && picker.value!==value) {
            picker.value=value;
            picker.dispatchEvent(new Event('change'));
        }
    }
    window.routerClients = () => {
        const radio=state?.radios.find(r=>r.dev===device);
        if (!radio) return '';
        const e=WifiCore.escape;
        const rows=radio.clients.map(c=>{
            const bars=c.rssi==null ? 0 : c.rssi>=-55 ? 4 : c.rssi>=-67 ? 3 : c.rssi>=-75 ? 2 : 1;
            const tone=bars>=3?'green':bars===2?'amber':bars?'red':'';
            const levels='<i class="on"></i>'.repeat(bars)+'<i></i>'.repeat(4-bars);
            const rate=v=>Number.isFinite(v)?e(v)+' Mbps':'—';
            return '<button type="button" class="list-item router-client" data-station="'+e(c.mac)+'" aria-pressed="'+(c.mac===station)+'"'+(roam||scanning?' disabled':'')+'>'+
                '<span class="list-lead '+tone+'"><span class="bars">'+levels+'</span></span>'+
                '<span class="list-main"><span class="list-title"><span>'+e(c.name||'未命名终端')+'</span>'+
                (c.mac===station?'<span class="tag is-quiet">观测中</span>':'')+'</span>'+
                '<span class="list-sub mac">'+e(c.mac.toUpperCase())+'</span>'+
                '<span class="list-sub router-rates"><span>收 '+rate(c.rxSpeed)+'</span><span>发 '+rate(c.txSpeed)+'</span></span></span>'+
                '<span class="list-trail"><b>'+e(c.rssi??'—')+'</b>'+(bars?' dBm':'')+'</span></button>';
        }).join('');
        return '<section class="card is-list router-clients" aria-label="关联终端"><div class="card-title"><h2>关联终端 <small>'+
            e(radio.dev)+' · '+radio.clients.length+' 台</small></h2></div>'+
            (rows || '<p class="list-empty">当前接口没有关联终端</p>')+'</section>';
    };
    // Channels and Nearby Wi-Fi without a wireless interface: the tab stays, the page is one empty card.
    window.routerNoRadio = page => {
        const t = WifiI18n.t, e = WifiCore.escape;
        return '<div class="'+page+'-page"><section class="card empty router-empty"><span data-icon="plug"></span><h3>'+
            e(t('router.noRadio.title'))+'</h3><p>'+e(t('router.noRadio.'+page))+'</p></section></div>';
    };
    window.routerWiredCard = data => {
        const escape = WifiCore.escape;
        return '<div class="overview"><section class="dark-console hero router-wired is-idle">'+
            '<div class="console-label">路由器 WAN</div><div class="console-value"><b class="is-text">'+
            (data.wan?'已连接':'未连接')+'</b></div><p>LAN · '+escape(data.connection.ip || '—')+
            '</p><p>网关 · '+escape(data.connection.gateway || '—')+'</p></section>';
    };
    async function refresh() {
        if (fetching || stopped || document.hidden) return;
        fetching = true;
        try {
            state = await request('snapshot');
            el('router-status').classList.remove('is-bad');
            publish();
        } catch (error) {
            el('router-status').classList.add('is-bad');
            el('router-note').textContent = error.message;
        } finally { fetching = false; }
    }
    async function scan() {
        if (scanning || !device) return;
        if (!confirm('将扫描所选无线接口，可能短暂影响该频段连接。继续吗？')) return;
        scanning = true;
        const dev = device;
        publish();
        try {
            const result = await request('scan',{dev});
            if (dev !== device) return;
            networks = result.networks.map(n=>{
                let frequency = n.frequency;
                if (!frequency && n.channel) {
                    const band = WifiCore.band(connection.frequency);
                    frequency = band==='6' ? 5950+5*n.channel : n.channel===14 ? 2484 :
                        n.channel<14 ? 2407+5*n.channel : 5000+5*n.channel;
                }
                return {...n,frequency,center0:frequency};
            });
            scanTime = Date.now();
        } catch (error) { notice(error.message); }
        finally { scanning = false; publish(); }
    }

    function save(text, ext) {
        const link = document.createElement('a');
        const url = URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));
        link.href = url;
        link.download = 'WiFi-Clear-'+Date.now()+'.'+ext;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),5000);
    }
    function stop() {
        if (job) job.abort();
    }
    async function run(raw, suite) {
        const diagnostic = window.WifiWindowsDiagnostics;
        const failed = suite ? window.onSuiteFailed : window.onProFailed;
        if (job || roam) {
            if (!diagnostic?.failed('请先结束当前任务')) failed();
            notice('请先结束当前任务');
            return;
        }
        const config = JSON.parse(raw);
        const {kind,target,count,timeout,size} = config;
        const id = 'router-'+(++generation);
        const controller = job = new AbortController();
        const emit = (type,data={}) => {
            const event = {...data,type,id,kind};
            if (suite) window.onSuiteEvent(event);
            else if (!diagnostic?.event(event)) window.onProEvent(event);
        };
        async function get(action, data={}) {
            const result = await request(action,data,controller.signal);
            controller.signal.throwIfAborted();
            return result;
        }
        async function probes(stage, limit) {
            for (let index=1; !limit || index<=limit; index++) {
                const start = Date.now();
                const result = await get('ping',{target,size,timeout});
                emit('row',{stage,index,...result});
                if (index !== limit) await sleep(Math.max(0,(config.interval || 1000)-(Date.now()-start)));
                controller.signal.throwIfAborted();
            }
        }
        emit('start',{target,total:kind==='trace'?16:count||0});
        try {
            switch (kind) {
            case 'ping':
                await probes('ping',count);
                break;
            case 'health':
            case 'sitecheck': {
                await probes(kind==='health'?'gateway':'ping',kind==='health'?4:count);
                if (kind==='health') emit('row',{stage:'dns',...config.dns ? await get('dns',{target:config.dns}) : {status:'skip'}});
                emit('row',{stage:'web',...config.url ? await get('download',{url:config.url,mb:1}) : {status:'skip'}});
                if (kind==='sitecheck') emit('row',{stage:'speed',...config.lanServer ?
                    await get('speed',{target:config.lanServer,port:config.lanPort,seconds:config.seconds,down:true}) : {status:'skip'}});
                break;
            }
            case 'ipquery':
                emit('row',{stage:kind,...await get(kind,{lang:document.documentElement.lang})});
                break;
            case 'download': {
                const row = await get(kind,{url:config.url,mb:config.mb});
                emit('row',{stage:kind,...row});
                if (row.status==='error') throw Error(row.redirectRefused?'请使用最终的 HTTPS 地址':'下载失败，请检查目标地址');
                break;
            }
            case 'speed':
                for (const direction of config.direction==='both'?['up','down']:[config.direction]) {
                    const row = await get('speed',{target,port:config.port,seconds:config.seconds,down:direction==='down'});
                    emit('row',{stage:direction,...row});
                }
                break;
            case 'discovery':
            case 'cameras':
            case 'neighbors': {
                const {neighbors} = await get('devices');
                emit('row',{neighbors:neighbors.map(n=>({...n,vendor:identity(n.mac).manufacturer}))});
                break;
            }
            case 'ipconfig':
                emit('row',{lan:state.lan,gateway:state.gateway,dns:state.dns,wan:state.wan});
                break;
            case 'dns':
                emit('row',await get('dns',{target}));
                break;
            case 'trace':
            case 'route':
                for (const row of (await get('trace',{target})).rows) emit('row',row);
                break;
            case 'ports':
            case 'tcp': {
                const ports = kind==='ports' ? config.ports.split(',').map(Number) : [Number(config.port)];
                WifiProfessional.ipv4(target);
                if (ports.length>8) throw Error('一次最多指定 8 个端口');
                for (const port of ports) emit('row',await get('tcp',{target,port,timeout}));
                break;
            }
            default: throw Error('当前设备未提供此操作');
            }
            emit('done',{completed:true,reason:'已完成'});
        } catch (error) {
            const reason = controller.signal.aborted?'已停止':error.message;
            emit('done',{reason,error:!controller.signal.aborted,completed:false});
            if (!controller.signal.aborted) notice(reason);
        } finally { job = null; }
    }

    function stopRoam() {
        if (!roam) return;
        const {id,start,controller} = roam;
        controller.abort();
        roam = null;
        window.onRoamEvent({type:'stop',id,t:performance.now()-start,reason:'已停止'});
        publish();
    }
    async function startRoaming(target,interval) {
        if (roam || job || !station || !connection.connected) {
            window.onRoamStartFailed();
            notice('请选择已关联的无线终端并结束其他测试');
            return;
        }
        const id='roam-'+(++generation), start=performance.now(), controller=new AbortController();
        roam={id,start,controller};
        window.onRoamEvent({type:'start',id,target,interval,wallTime:Date.now(),sample:{...connection,t:0}});
        publish();
        while (roam?.id===id && performance.now()-start<600000) {
            const t=performance.now()-start;
            try {
                const result=await request('ping',{target,timeout:800},controller.signal);
                if (roam?.id!==id) return;
                window.onRoamEvent({...result,type:'probe',id,t,end:performance.now()-start,rtt:result.ms});
            } catch (error) {
                if (!controller.signal.aborted) notice(error.message);
                break;
            }
            await sleep(Math.max(0,interval-(performance.now()-start-t)));
            if (roam?.id!==id) return;
            await refresh();
            if (roam?.id===id) window.onRoamEvent({...connection,type:'sample',id,t:performance.now()-start});
        }
        if (roam?.id===id) stopRoam();
    }
    let audio;
    function signalTone(rssi) {
        if (!audio || audio.state!=='running') return;
        const source=audio.createOscillator(), gain=audio.createGain();
        gain.gain.value=0.04;
        source.frequency.value=Math.max(200,Math.min(1500,(rssi+110)*14));
        source.connect(gain).connect(audio.destination);
        source.start();
        source.stop(audio.currentTime+0.08);
    }
    function settings() { window.parent.location.href=luci.url('admin','network','wireless'); }
    function back() { window.parent.location.href=luci.url('admin','status','overview'); }
    function terminal(target,port,kind,user) {
        if (!['ssh','telnet'].includes(kind)) return;
        if (!/^[a-zA-Z0-9.-]+$/.test(target) || !/^[a-zA-Z0-9_.-]*$/.test(user) || !Number.isInteger(port) || port<1 || port>65535)
            return notice('请检查主机、端口和用户名');
        location.href=kind+'://'+(user?encodeURIComponent(user)+'@':'')+target+':'+port;
    }
    window.Android=Object.freeze({
        platform:'router',refresh,scan,openSettings:settings,requestPermissions:settings,
        applyLanguage(){},applyAppearance(){},minimize:back,
        isSystemDark:()=>matchMedia('(prefers-color-scheme: dark)').matches,
        systemLanguages:()=>navigator.languages.join(','),
        runProfessional:raw=>run(raw,false),startSuite:raw=>run(raw,true),stopProfessional:stop,stopSuite:stop,
        startRoaming,stopRoaming:stopRoam,signalTone,openTerminal:terminal,
        lookupMac:mac=>window.onMacResult({mac,...identity(mac)}),
        share:text=>save(text,'txt'),exportCSV:text=>save(text,'csv'),
        exportFieldReport:text=>save(text,'html'),exportProject:text=>save(text,'json'),
        pickPlanImage:()=>el('field-file')?.click()
    });
    document.addEventListener('DOMContentLoaded',()=>{
        el('router-back').onclick=back;
        el('router-radio').onchange=e=>{
            device=e.target.value;
            station=undefined;
            resetScan();
            publish();
        };
        el('router-station').onchange=e=>{
            station=e.target.value;
            window.onNativeData({connection:{connected:false},permission:true,wifiEnabled:true,locationEnabled:true,networks:[]});
            publish();
        };
        document.addEventListener('click',event=>{
            const row=event.target.closest('[data-station]');
            if (row) select('router-station',row.dataset.station);
            if (event.target.closest('[data-field-action="monitor-sound"]') && window.AudioContext) {
                audio ||= new AudioContext();
                audio.resume();
            }
        });
        loadVendors().catch(error=>notice(error.message));
        setInterval(()=>{if (!roam && !scanning) refresh();}, 4000);
        document.addEventListener('visibilitychange',()=>{
            if (document.hidden) {stop();stopRoam();}
            else refresh();
        });
    });
})();
