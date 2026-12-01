'use strict';
const I18N=WifiI18n,T=I18N.t;
const C=WifiCore, $=s=>document.querySelector(s), esc=C.escape;
const icons={roam:'M4 6h11l-3-3M20 18H9l3 3M17 8a4 4 0 0 1 0 8M7 16a4 4 0 0 1 0-8',wifi:'M2 8.5a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0M12 19h.01',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',chart:'M3 20V4M3 20h18M5 17c3 0 3-10 6-10s3 10 6 10M13 17c2 0 3-6 5-6s2 6 4 6',radar:'M20 12a8 8 0 1 1-8-8M12 8a4 4 0 1 0 4 4M12 12l8-8M17 3l4 0 0 4',book:'M12 5v15M12 5C8 2 3 3 3 3v15s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2',shield:'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',refresh:'M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1',share:'M12 15V3M8 7l4-4 4 4M5 13v7h14v-7',arrow:'M5 12h14M14 7l5 5-5 5',info:'M12 11v6M12 7h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',check:'M5 12l4 4L19 6',bolt:'M13 2L4 14h7l-1 8 10-13h-7z',location:'M12 21s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12M12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6',chevron:'M9 6l6 6-6 6',back:'M15 6l-6 6 6 6',search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4',history:'M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2'};
function icon(name){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.info}"/></svg>`;}
// The numeral font (Barlow, Latin subset) is for digits and units. Outside Chinese, a value cell that holds words
// (a translated status, a name) uses the interface font instead, so Cyrillic and Turkish letters never mix fonts.
const NUMERAL_FONT='.advanced-row dd,.channel-comparison .num-cell,.channel-comparison thead strong,.detail-count,.detail-identity p,.health-highlights b,.health-stage b,.learn-card .eyebrow,.link-number,.list-card .network-bssid,.list-card .signal-value b,.mini-rssi b,.num,.ping-detail>.pro-kv dd,.ping-latest strong,.ping-record-head b,.ping-record-head strong,.pro-kv dd,.pro-rows dd,.rank-number,.reco-number,.roam-current code,.roam-stat strong,.scale-ticks,.seg-count';
const NUMERAL_TOKENS=/\b(?:dBm|dB|Mbps|MB\/s|MHz|GHz|ms|µs|μs|s|W|km|mm|m|TB|TiB|MiB|Byte|Bytes|bytes|ICMP|TTL|RTT|MCS|GI|IPv4|IPv6|[0-9a-fA-F]{1,4}(?=[:.\-]|$)|[0-9a-fA-F]{2})\b/g;
function markNumeralText(root){const words=!/^zh/.test(I18N.language());root.querySelectorAll(NUMERAL_FONT).forEach(e=>e.classList.toggle('num-text',words&&/\p{L}/u.test(e.textContent.replace(NUMERAL_TOKENS,''))));}
function hydrate(){document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));markNumeralText(document);}
const native=!!window.Android;
const demo=false; // Production data only; historical reports retain their original labels.
let page='overview', band='2.4', networkBand='all', search='', sort='signal', history=[], lastSample=0, toastTimer, selectedId=null;
let detailContext=null,detailTab='info';
const S=WifiSelection;
const R=WifiRoaming;
const Pro=WifiProfessionalUI.create({data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},roamingBusy:()=>!!roamSession?.running||roamPending,exportText,showSheet,navigate:p=>{page=p;render();window.scrollTo(0,0);},scan:()=>{if(native&&!demo)Android.scan();else toast(T('common.scanInApp'));}});
const Extra=WifiVideoTools.create({openTool:(id,target)=>{Suite.openTarget(target);Pro.openTool(id,target);},data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},otherBusy:()=>Pro.busy()||!!roamSession?.running||roamPending,scan:()=>{if(native&&!demo)Android.scan();},navigate:p=>{page=p;render();},manual:()=>{Pro.click({target:{closest:selector=>selector==='[data-pro-tool]'?{dataset:{proTool:'coverage'}}:null}});}});
const Field=WifiFieldworkUI.create({data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},otherBusy:()=>Suite.busy()||Extra.busy()||Pro.localBusy()||!!roamSession?.running||roamPending,scan:()=>{if(native&&!demo)Android.scan();else toast(T('common.scanInApp'));},showSheet,details,arView:()=>Extra.detail('survey')});
const Suite=WifiSuiteUI.create({data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},otherBusy:()=>Pro.localBusy()||Extra.busy()||Field.busy()||!!roamSession?.running||roamPending});window.ReportsDesk=WifiReports.create({demo:()=>demo,toast,title:id=>WifiProfessional.tools.find(t=>t.id===id)?.title||(id==='roaming'?T('tools.roamingHistory'):id),render:()=>{if(page==='professional')render(true);}});window.ProSuite=Suite;window.onSuiteEvent=e=>Suite.onEvent(e);window.onSuiteFailed=()=>Suite.failed();
window.FieldDesk=Field;window.onPlanImage=s=>Field.adoptImage(s);window.onFieldHidden=()=>{Field.hidden();Suite.hidden();};
document.addEventListener('pointerdown',e=>Field.pointerDown(e));document.addEventListener('pointerup',e=>Field.pointerUp(e));
window.VideoExtras=Extra;window.onSurveyResult=r=>Extra.onSurvey(r);window.onSurveyHistory=reports=>Extra.onHistory(reports);
window.onProEvent=e=>{if(!Field.onEvent(e)&&!Extra.onEvent(e))Pro.onEvent(e);};window.onProFailed=()=>{Pro.failed();Extra.failed();Field.failed();};window.onMacResult=r=>{Pro.macResult(r);Suite.macResult(r);};
let roamSession=null,roamPending=false,roamTimer=null,roamTick=0;
const roamConfig={target:'',interval:1000};
try{roamSession=R.restore(JSON.parse(localStorage.getItem('roam-last')||'null'));}catch(e){}
function updateRoam(){if(page==='roaming')render(true);}
function saveRoam(){if(roamSession)try{localStorage.setItem('roam-last',JSON.stringify(roamSession));}catch(e){toast(T('common.storageFullExport'));}}
window.onRoamStartFailed=()=>{roamPending=false;updateRoam();};
window.onRoamEvent=e=>{if(demo)return;roamPending=false;if(e.type==='start')roamSession=R.create(e);else R.accept(roamSession,e);if(e.type==='stop')saveRoam();updateRoam();};
function startRoam(){
 if(Pro.busy()||Extra.busy()){toast(T('roaming.stopToolsFirst'));return;}
 if(roamSession?.running||roamPending)return;
 const target=roamConfig.target.trim()||data.connection?.gateway||'';if(!R.validTarget(target)){toast(T('roaming.invalidTarget'));return;}
 roamConfig.target=target;
 if(!native){toast(T('common.runTestsInApp'));return;}
 if(!data.connection?.connected){toast(T('common.connectWifiToTest'));return;}
 roamPending=true;updateRoam();Android.startRoaming(target,roamConfig.interval);
}
function stopRoam(){if(native)Android.stopRoaming();}
document.addEventListener('visibilitychange',()=>{if(document.hidden){Pro.hidden();Extra.hidden();Field.hidden();}});
let data={networks:[],connection:{},scanState:native?'loading':'unavailable'};
// Built per render so a language change applies without reloading.
const titles=()=>({
 overview:[T('nav.overview'),T('page.overviewSubtitle')],
 channels:[T('nav.channels'),T('page.channelsSubtitle')],
 networks:[T('nav.networks'),T('page.networksSubtitle')],
 professional:[T('nav.toolbox'),T('page.toolboxSubtitle')],
 roaming:[T('nav.roaming'),T('page.roamingSubtitle')],
 learn:[T('nav.glossary'),T('page.glossarySubtitle')]
});
function glossary(){const glossary={
 signal:[T('common.signalStrength'),T('glossary.signal.body'),'RSSI / dBm',T('glossary.signal.tip')],
 band:[T('common.band'),T('glossary.band.body'),'2.4 / 5 / 6 GHz',T('glossary.band.tip')],
 channel:[T('common.channel'),T('glossary.channel.body'),'Channel',T('glossary.channel.tip')],
 width:[T('common.channelWidth'),T('glossary.width.body'),'20 / 40 / 80 / 160 / 320 MHz',T('glossary.width.tip')],
 speed:[T('common.linkSpeed'),T('glossary.linkSpeed.body'),'Link speed / Mbps',T('glossary.linkSpeed.tip')],
 security:[T('common.security'),T('glossary.security.body'),'WPA2 / WPA3 / OWE',T('glossary.security.tip')],
 bssid:[T('common.bssid'),T('glossary.bssid.body'),'BSSID',T('glossary.bssid.tip')],
 ip:[T('common.localAddress'),T('glossary.ip.body'),'IP / Gateway / DNS',T('glossary.ip.tip')]};
Object.assign(glossary,{"ping": [T('glossary.ping.title'), T('glossary.ping.body'), "Ping / RTT", T('glossary.ping.tip')], "loss": [T('common.packetLoss'), T('glossary.loss.body'), "Packet Loss", T('glossary.loss.tip')], "jitter": [T('common.jitter'), T('glossary.jitter.body'), "Jitter", T('glossary.jitter.tip')], "iperf": [T('glossary.iperf.title'), T('glossary.iperf.body'), "iPerf3 / Throughput", T('glossary.iperf.tip')], "units": [T('glossary.units.title'), T('glossary.units.body'), "Mbps / MB/s", T('glossary.units.tip')], "duplex": [T('glossary.streams.title'), T('glossary.streams.body'), "Upload / Download / Streams", T('glossary.streams.tip')], "tcp": [T('glossary.tcpudp.title'), T('glossary.tcpudp.body'), "TCP / UDP", T('glossary.tcpudp.tip')], "port": [T('glossary.ports.title'), T('glossary.ports.body'), "Port", T('glossary.ports.tip')], "cidr": [T('glossary.subnet.title'), T('glossary.subnet.body'), "Subnet / CIDR", T('glossary.subnet.tip')], "dhcp": [T('glossary.dhcp.title'), T('glossary.dhcp.body'), "DHCP", T('glossary.dhcp.tip')], "dns": [T('common.dnsLookup'), T('glossary.dns.body'), "DNS", T('glossary.dns.tip')], "nat": [T('glossary.nat.title'), T('glossary.nat.body'), "NAT", T('glossary.nat.tip')], "ssh": [T('glossary.ssh.title'), T('glossary.ssh.body'), "SSH / Telnet", T('glossary.ssh.tip')], "fingerprint": [T('glossary.hostkey.title'), T('glossary.hostkey.body'), "SSH Host Key / SHA256", T('glossary.hostkey.tip')], "trace": [T('glossary.trace.title'), T('glossary.trace.body'), "Traceroute / TTL", T('glossary.trace.tip')], "poe": [T('glossary.poe.title'), T('glossary.poe.body'), "PoE / PSE / PD", T('glossary.poe.tip')], "mcs": [T('glossary.mcs.title'), T('glossary.mcs.body'), "MCS / QAM", T('glossary.mcs.tip')], "nss": [T('glossary.nss.title'), T('glossary.nss.body'), "NSS / MIMO", T('glossary.nss.tip')], "ofdma": [T('glossary.ofdma.title'), T('glossary.ofdma.body'), "OFDMA / RU / MRU", T('glossary.ofdma.tip')], "gi": [T('glossary.gi.title'), T('glossary.gi.body'), "GI", T('glossary.gi.tip')], "mlo": [T('glossary.mlo.title'), T('glossary.mlo.body'), "MLO / MLD / EMLSR", T('glossary.mlo.tip')], "roam": [T('glossary.roam.title'), T('glossary.roam.body'), "Roaming / 802.11k/v/r", T('glossary.roam.tip')], "arp": [T('glossary.arp.title'), T('glossary.arp.body'), "ARP", T('glossary.arp.tip')], "db": [T('glossary.db.title'), T('glossary.db.body'), "dB / dBm", T('glossary.db.tip')], "fresnel": [T('glossary.fresnel.title'), T('glossary.fresnel.body'), "Fresnel Zone", T('glossary.fresnel.tip')], "rtsp": [T('glossary.rtsp.title'), T('glossary.rtsp.body'), "RTSP / Main Stream / Sub Stream", T('glossary.rtsp.tip')], "acceptance": [T('glossary.threshold.title'), T('glossary.threshold.body'), "Acceptance / Threshold", T('glossary.threshold.tip')]});return glossary;}
function val(v,suffix=''){return v===null||v===undefined||v===''||v===-1?'—':esc(v)+suffix;}
function tooltip(key){return `<button class="help" data-help="${key}" aria-label="${T('glossary.explain',{glossary:glossary()[key][0]})}">?</button>`;}
function onlineNetworks(){return (data.networks||[]).filter(n=>Number.isFinite(n.ageMs)&&n.ageMs<120000);}
function getConnectedScan(){return onlineNetworks().find(n=>n.bssid===data.connection?.bssid);}
// The top-bar title stays on one line: if it and the scan button's text do not both fit, the button shows its icon alone.
// Inside a tool the scan button is hidden; a tool title that is still too long ends in an ellipsis, and the tool's own
// heading in the page shows it in full.
function fitTopbar(){const bar=document.querySelector('.topbar'),crumb=document.querySelector('.breadcrumb');if(!bar||!crumb)return;bar.classList.remove('scan-compact');if(crumb.scrollWidth>crumb.clientWidth+1)bar.classList.add('scan-compact');}
window.addEventListener('resize',fitTopbar);
try{if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fitTopbar);}catch(e){}
function renderBanner(){
 $('#mode-badge').textContent=native?T('badge.live'):T('badge.noPhone');
 let html='';
 if(!native)html=`<div class="notice">${T('banner.browser')}</div>`; else if(data.scanState==='loading')html=`<div class="notice">${T('banner.loading')}</div>`;
 else if(!data.permission)html=`<div class="notice"><span data-icon="location"></span><span><b>${T('banner.permission.title')}</b><br>${T('banner.permission.body')}</span><button data-action="permission">${T('banner.permission.button')}</button></div>`;
 else if(!data.wifiEnabled)html=`<div class="notice"><span data-icon="wifi"></span><span>${T('banner.wifiOff')}</span><button data-action="wifi-settings">${T('banner.wifiOff.button')}</button></div>`;
 else if(!data.locationEnabled)html=`<div class="notice"><span data-icon="location"></span><span>${T('banner.locationOff')}</span><button data-action="location-settings">${T('banner.locationOff.button')}</button></div>`;
 else if(data.scanState==='failed')html='<div class="notice"><span data-icon="info"></span><span>'+esc(data.message||T('banner.scanStale'))+'</span></div>';
 $('#status-banner').innerHTML=html;
 $('#scan-label').textContent=data.scanState==='scanning'&&!demo?T('scan.scanning'):T('scan.refresh');
 $('#scan-button').disabled=data.scanState==='scanning'&&!demo;fitTopbar();
 $('#update-time').textContent=demo?T('footer.sample'):data.sampleTime?T('footer.updated',{toLocaleTimeString:I18N.time(data.sampleTime,{hour12:false})}):T('footer.waiting');
}
const compactNavigation=window.matchMedia('(max-width:850px)');
function updateNavigation(){
 const inTools=page==='learn' || (compactNavigation.matches && page==='roaming');
 document.querySelectorAll('.sidebar nav [data-page]').forEach(button=>{
  const selected=inTools?button.dataset.page==='professional':button.dataset.page===page;
  button.classList.toggle('active',selected);
  button.setAttribute('aria-current',selected?'page':'false');
 });
 // On phones the page heading is hidden and the top-bar title carries the page name.
 const crumb=$('#crumb');if(compactNavigation.matches){crumb.setAttribute('role','heading');crumb.setAttribute('aria-level','1');}else{crumb.removeAttribute('role');crumb.removeAttribute('aria-level');}
}
compactNavigation.addListener(updateNavigation);
function toolContext(){if(page==='professional')return Pro.current();if(page==='learn'||(page==='roaming'&&compactNavigation.matches))return {id:page,title:titles()[page][0]};return null;}
function toolBack(){if(page==='professional'){if(Pro.back()){window.scrollTo(0,0);return;}}else{Field.leave();page='professional';}render();window.scrollTo(0,0);}
function render(preserve=false){
 const channelOpen=preserve&&!!document.querySelector('.channel-selector')?.open,active=document.activeElement;
 const fieldAttr=active?.matches('input,select,textarea')?active.getAttributeNames().find(k=>k.startsWith('data-')):null;
 const focusSelector=fieldAttr?'['+fieldAttr+'='+JSON.stringify(active.getAttribute(fieldAttr))+']':active?.matches('input,select,textarea')&&active.id?'#'+active.id:null;
 const caret=focusSelector?{start:active.selectionStart,end:active.selectionEnd}:null;
 const panelStates=preserve?Array.from(document.querySelectorAll('#content details')).map(x=>x.open):[],password=preserve?document.querySelector('#pro-password')?.value:null;
 const scrollY=window.scrollY, chartOffsets=preserve?Array.from(document.querySelectorAll('.chart-frame')).map(e=>e.scrollLeft):[];
 const t=titles()[page],context=toolContext();$('#crumb').textContent=context?context.title:t[0];$('#page-title').textContent=t[0];$('#page-subtitle').textContent=t[1];fitTopbar();
 // Inside a tool (or roaming / glossary, reached from the toolbox) the phone top bar shows back + tool title.
 document.body.classList.toggle('in-tool',!!context);document.body.classList.toggle('tool-has-history',!!context&&page==='professional'&&context.id!=='history');
 updateNavigation();
 renderBanner();$('#content').innerHTML=page==='overview'?overview():page==='channels'?channels():page==='networks'?networks():page==='roaming'?WifiRoamingView.view(roamSession,roamConfig,demo,data.connection,roamPending):page==='professional'?Pro.view():learn();
 document.querySelector('.page-heading').hidden=page==='professional' && !!document.querySelector('#content .pro-tool-nav');
 hydrate();
 if(preserve){document.querySelectorAll('#content details').forEach((x,i)=>{if(i<panelStates.length)x.open=panelStates[i];});const pw=document.querySelector('#pro-password');if(pw&&password!==null&&password!==undefined)pw.value=password;document.querySelectorAll('.chart-frame').forEach((e,i)=>e.scrollLeft=chartOffsets[i]||0);window.scrollTo(0,scrollY);}
 if(channelOpen&&document.querySelector('.channel-selector'))document.querySelector('.channel-selector').open=true;
 if(preserve&&focusSelector){const next=document.querySelector(focusSelector);if(next&&!next.disabled){next.focus({preventScroll:true});if(caret?.start!==null&&typeof next.setSelectionRange==='function')try{next.setSelectionRange(caret.start,caret.end);}catch(ignored){}}}
}
const tiers=()=>[T('tier.veryWeak'),T('tier.weak'),T('tier.fair'),T('tier.good'),T('tier.veryStrong')];
function minus(v){return String(v).replace(/^-/,'−');}
function chevron(){return `<span class="chevron">${icon('chevron')}</span>`;}
function signalScale(rssi,q,valid){
 const active=valid?tiers().indexOf(q.label):-1,pos=valid?(Math.max(-90,Math.min(-30,rssi))+90)/60*100:null;
 const ticks=[[-90,0],[-80,16.67],[-70,33.33],[-60,50],[-50,66.67],[-30,100]];
 return `<div class="signal-scale" role="img" aria-label="${valid?T('overview.scaleAria',{minus:minus(rssi),label:q.label}):T('overview.scaleAriaNone')}"><div class="scale-labels" aria-hidden="true">${tiers().map((t,i)=>`<span class="${i===active?'active':''}">${t}</span>`).join('')}</div><div class="scale-bar" aria-hidden="true"><div class="scale-track">${tiers().map((t,i)=>`<span class="${i===active?'active':''}"></span>`).join('')}</div>${pos===null?'':`<i class="scale-marker" style="left:${pos.toFixed(1)}%"></i>`}</div><div class="scale-ticks" aria-hidden="true">${ticks.map(([v,p],i)=>`<span${i&&i<ticks.length-1?` style="left:${p}%"`:''}>${minus(v)}</span>`).join('')}</div></div>`;
}
function sparkline(){
 const last=history.length?history[history.length-1].t:0,win=history.filter(p=>p.t>=last-60000);
 if(win.length<2)return `<div class="hero-trend"><span class="hero-trend-empty">${T('overview.sparkWaiting')}</span></div>`;
 const rs=win.map(p=>p.r),lo=Math.min(...rs),hi=Math.max(...rs),span=Math.max(1,last-win[0].t),secs=Math.max(1,Math.round(span/1000));
 const W=236,H=36,mid=(lo+hi)/2,range=Math.max(8,hi-lo);
 const pts=win.map(p=>[(4+(p.t-win[0].t)/span*(W-10)).toFixed(1),(H/2-(p.r-mid)/range*(H-10)).toFixed(1)]),end=pts[pts.length-1];
 return `<div class="hero-trend"><div class="hero-trend-text"><small>${T('overview.sparkLast',{secs})}</small><b>${T('overview.sparkSwing',{hi:hi-lo})}</b></div><svg class="sparkline" viewBox="0 0 ${W} ${H}" role="img" aria-label="${T('overview.sparkAria',{secs,minus:minus(lo),minus2:minus(hi)})}"><path d="M${pts.map(p=>p.join(',')).join(' L')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${end[0]}" cy="${end[1]}" r="4" fill="currentColor" stroke="var(--hero-bg)" stroke-width="2"/></svg></div>`;
}
function overview(){
 const n=data.connection||{},scan=getConnectedScan(),connected=!!n.connected,valid=connected&&C.validRssi(n.rssi),q=C.quality(valid?n.rssi:NaN);
 const ch=C.channel(n.frequency),b=C.band(n.frequency),width=scan?.width;
 const sec=scan?C.security(scan.capabilities):T('overview.pendingScan');
 const online=onlineNetworks(),count=online.length;
 const name=n.ssid||T('overview.nameNeedsPermission'),meta=[b?b+' GHz':T('overview.bandPending'),C.standard(n.standard),sec].join(' · ');
 const head=connected?`<button class="hero-ssid" data-action="connection" aria-label="${T('overview.viewInfo',{name:esc(name)})}"><span class="hero-title"><span>${esc(name)}</span>${icon('chevron')}</span><span class="hero-meta">${esc(meta)}</span></button>`:`<div class="hero-ssid"><span class="hero-title"><span>${T('overview.connectTitle')}</span></span><span class="hero-meta">${T('overview.connectHint')}</span></div>`;
 const verdict=valid?[T('overview.signalVerdict',{label:q.label}),q.hint]:connected?[T('overview.signalPending'),T('overview.readingSignal')]:[T('common.waitingConnection'),T('overview.connectToSee')];
 const cell=(cls,key,label,value,unit,note)=>`<button class="${cls}" data-help="${key}" aria-label="${T('overview.paramAria',{label,value:value==='—'?T('common.pending'):value+(unit?' '+unit:'')})}"><span class="param-label">${label}</span><span class="param-value">${value==='—'?'<span class="value-empty">–</span>':value}${unit?`<small>${unit}</small>`:''}</span><span class="param-note">${note}</span></button>`;
 const top=online.slice().sort((a,b)=>b.rssi-a.rssi).slice(0,3);
 return `<div class="overview">
 <section class="hero tone-${connected?q.tone:'muted'}" aria-label="${T('common.currentConnection')}"><div class="hero-head">${head}<span class="connection-state ${connected?(n.validated?'is-good':'is-pending'):'is-idle'}"><i class="dot"></i>${connected?(n.validated?T('overview.connectedOnline'):T('overview.connectedUnverified')):T('overview.notConnected')}</span></div><div class="hero-reading">${valid?`<span class="hero-rssi">${minus(n.rssi)}</span>`:`<span class="hero-rssi is-empty" aria-label="${T('overview.noReading')}">–</span>`}<span class="hero-unit">dBm</span><div class="hero-verdict"><strong>${verdict[0]}</strong><span>${verdict[1].replace(/(\uFF0C|\uFF1B)/g,'$1<br>')}</span></div></div>${signalScale(n.rssi,q,valid)}${connected?sparkline():`<button class="primary hero-action" data-action="wifi-settings">${icon('wifi')}${T('overview.openWifiSettings')}</button>`}</section>
 <section class="params-card" aria-label="${T('overview.keyParams')}">${cell('param-item param-primary','speed',T('common.linkSpeed'),val(n.linkSpeed),'Mbps',T('overview.negotiatedNotSpeed'))}${cell('param-item param-primary','channel',T('overview.currentChannel'),val(ch),'',b?T('overview.bandGhz',{b}):T('overview.shownWhenConnected'))}${cell('param-item','width',T('common.channelWidth'),width===8080?'80+80':val(width),'MHz',width?T('overview.occupiedRange'):T('common.waitingScan'))}</section>
 ${overviewSuggestion(n,b,count)}
 <section class="nearby-card" aria-label="${T('overview.nearbyWifi')}"><div class="nearby-head"><h2>${T('overview.nearbyWifi')} <span>${T('overview.nearbyCount',{count})}</span></h2><button class="see-all" data-page="networks">${T('common.viewAll')}</button></div>${miniRows(top)}</section>
 </div>`;
}
function overviewSuggestion(n,b,count){
 const s=n.connected&&b?channelSummary(C.recommendations(onlineNetworks(),b,n.bssid,n.frequency),b,n.frequency):null;
 const text=s&&s.keep?[T('overview.channelLowest',{channel:s.current.channel}),T('overview.keepChannel')]:s&&s.current?[T('overview.channelOverlaps',{channel:s.current.channel,neighborCount:s.current.neighborCount}),T('overview.switchTo',{channel:s.best.channel,pct:s.pct})]:[T('overview.lookAround'),count?T('overview.nearbyAps',{count}):T('overview.refreshForChannels')];
 return `<button class="suggest-row" data-page="channels"${b&&n.connected?` data-channel-band="${b}"`:''}><span class="suggest-icon">${icon('chart')}</span><span class="suggest-text"><strong>${text[0]}</strong><small>${text[1]}</small></span>${chevron()}</button>`;
}
function miniRows(list){
 if(!list.length)return `<div class="nearby-empty"><span>${data.permission===false?T('overview.nearbyAfterPermission'):T('overview.noRecentScan')}</span>${native&&data.permission===false?`<button class="secondary" data-action="permission">${T('banner.permission.button')}</button>`:''}</div>`;
 return list.map(n=>{const q=C.quality(n.rssi),lit=Math.max(1,tiers().indexOf(q.label)),ssid=n.ssid||T('common.hiddenNameNetwork'),current=n.bssid===data.connection?.bssid;
  return `<button class="mini-network" data-network="${esc(n.bssid)}" aria-label="${T('networks.viewInfoOperMlo',{ssid:esc(ssid),bssid:esc(n.bssid)})}">${signalBars(n.rssi)}<span class="mini-main"><span class="mini-name"><span>${esc(ssid)}</span>${current?`<span class="tag-current">${T('common.current')}</span>`:''}</span><span class="mini-meta">${T('networks.rowMeta',{val:val(C.channel(n.frequency)),val2:val(C.band(n.frequency)),security:esc(C.security(n.capabilities))})}</span></span><span class="mini-rssi"><b>${C.validRssi(n.rssi)?minus(n.rssi):'—'}</b><small>dBm</small></span></button>`;}).join('');
}
function signalBars(rssi){const q=C.quality(rssi),lit=Math.max(1,tiers().indexOf(q.label));return `<span class="mini-bars" role="img" aria-label="${T('overview.signalVerdict',{label:q.label})}">${[0,1,2,3].map(i=>`<i class="${i<lit?'on':''}"></i>`).join('')}</span>`;}
function networkRows(list){
 if(!list.length)return `<div class="list-empty"><span data-icon="radar"></span><h3>${data.permission===false?T('networks.waitPermission'):T('networks.noMatch')}</h3><p>${data.permission===false?T('networks.allowToScan'):T('networks.tryOther')}</p>${!demo&&data.permission===false?`<button class="primary" data-action="permission">${T('banner.permission.button')}</button>`:''}</div>`;
 // BSSID only where it is needed to tell rows apart: repeated or hidden SSIDs.
 const names={};list.forEach(n=>{const k=n.ssid||'';names[k]=(names[k]||0)+1;});
 return `<div class="network-row labels"><span>${T('common.networkName')}</span><span>${T('common.signalStrength')}</span><span>${T('common.channel')}</span><span class="band-col">${T('common.band')}</span><span class="security-col">${T('common.security')}</span><span></span></div>${list.map(n=>{const ssid=n.ssid||T('common.hiddenNameNetwork'),current=n.bssid===data.connection?.bssid,stale=!(n.ageMs<120000),sec=C.security(n.capabilities),showBssid=!n.ssid||names[n.ssid||'']>1;
  return `<button class="network-row" data-network="${esc(n.bssid)}" aria-label="${T('networks.viewInfoOperMlo',{ssid:esc(ssid),bssid:esc(n.bssid)})}"><span class="name">${signalBars(n.rssi)}<span class="net-main"><span class="mini-name"><span>${esc(ssid)}</span>${current?`<span class="tag-current">${T('common.current')}</span>`:''}</span><span class="mini-meta">${T('networks.rowMetaSec',{val:val(C.channel(n.frequency)),val2:val(C.band(n.frequency)),sec:esc(sec)})}${stale?` · <span class="stale">${T('networks.older')}</span>`:''}</span>${showBssid?`<span class="network-bssid">${esc(n.bssid)}</span>`:''}</span></span><span class="signal-value"><b>${C.validRssi(n.rssi)?minus(n.rssi):'—'}</b><small>dBm</small></span><span class="ch-col">${val(C.channel(n.frequency))}</span><span class="band-col">${val(C.band(n.frequency))} GHz</span><span class="security-col">${esc(sec)}</span><span class="row-chevron">${icon('chevron')}</span></button>`;}).join('')}`;
}
let hiddenChannels=new Set(),channelGroup='all';
// 5 GHz low / mid covers channels 36–144; the high range starts at channel 149.
function inChannelGroup(n){return band!=='5'||channelGroup==='all'||(channelGroup==='low'?n.frequency<5730:n.frequency>=5730);}
function channelChart(list,recommended=[]){
 const conn=data.connection||{},group=band==='5'?channelGroup:'all';
 const limits=band==='2.4'?[2397,2497]:band==='6'?[5925,7125]:group==='low'?[5150,5730]:group==='high'?[5730,5900]:[5150,5900];
 // 2.4 GHz, all of 5 GHz and the 5 GHz high range fit the card width (1 unit = 1 px); low / mid 5 GHz and 6 GHz scroll sideways.
 const avail=Math.max(300,Math.min(960,Math.round((document.querySelector('#content')?.clientWidth||358)-24)));
 // 6 GHz scrolls sideways (1900 units) unless it has no recent networks. Its width is nudged so that no channel label
 // sits on the right edge of the first screen, where the scroll box would cut it in half (seen on a 360 px phone).
 const wide6=w=>{const at=ch=>30+(5950+5*ch-5925)/1200*(w-38),near=[1,17,33,49,65].some(ch=>Math.abs(at(ch)-avail)<16);return near?null:w;};
 const W=band==='6'?(list.length?[1900,1860,1940,1820,1980,1780].map(wide6).find(Boolean)||1900:avail):group==='low'?Math.max(avail,720):avail,fit=W===avail,H=176,left=30,right=8,top=16,bottom=150;
 const x=f=>left+(f-limits[0])/(limits[1]-limits[0])*(W-left-right),y=r=>bottom-(Math.max(-87,Math.min(-30,r))+90)/60*(bottom-top);
 const textWidth=s=>Array.from(String(s)).reduce((w,c)=>w+(c.charCodeAt(0)>255?12:6.6),4);
 const boxes=[],free=b=>b.x0>=0&&b.x1<=W&&!boxes.some(o=>b.x0<o.x1+4&&b.x1>o.x0-4&&b.y0<o.y1+2&&b.y1>o.y0-2);
 let svg='<defs><clipPath id="plot"><rect x="'+left+'" y="'+top+'" width="'+(W-left-right)+'" height="'+(bottom-top)+'"/></clipPath></defs>';
 for(const r of [-40,-60,-80])svg+=`<line x1="${left}" x2="${W-right}" y1="${y(r).toFixed(1)}" y2="${y(r).toFixed(1)}" stroke="var(--line)"/><text x="0" y="${(y(r)+4).toFixed(1)}" fill="var(--muted)" font-size="12">${minus(r)}</text>`;
 const pick=recommended[0],current=band===C.band(conn.frequency)?C.channel(conn.frequency):null;
 if(pick){const center=x(C.freq(pick.channel,band)),half=Math.max(4,10/(limits[1]-limits[0])*(W-left-right)),rx=Math.max(left,center-half),rw=Math.max(0,Math.min(W-right,center+half)-rx);
  if(rw>0){const label=T('channels.firstChoice',{channel:pick.channel}),lw=textWidth(label),lx=Math.max(left+lw/2,Math.min(W-right-lw/2,rx+rw/2));boxes.push({x0:lx-lw/2,x1:lx+lw/2,y0:0,y1:top});
   svg+=`<rect x="${rx.toFixed(1)}" y="${top}" width="${rw.toFixed(1)}" height="${bottom-top}" rx="3" fill="var(--accent)" fill-opacity=".22"/><text class="cjk" x="${lx.toFixed(1)}" y="11" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">${label}</text>`;}}
 const tickSets={'2.4':[1,2,3,4,5,6,7,8,9,10,11,12,13,14],'6':[1,17,33,49,65,81,97,113,129,145,161,177,193,209,225],all:[36,52,100,116,132,149,165],low:[36,44,52,60,100,108,116,124,132,140],high:[149,153,157,161,165,169,173,177]};
 const strong=[pick?.channel,current].filter(c=>Number.isFinite(c)),ticks=band==='5'?tickSets[group]:tickSets[band];
 const placed=strong.slice();ticks.forEach(ch=>{const px=x(C.freq(ch,band));if(px>=left-6&&px<=W-right+6&&!placed.some(o=>Math.abs(x(C.freq(o,band))-px)<(fit&&band!=='2.4'?26:14)))placed.push(ch);});
 placed.forEach(ch=>{const px=x(C.freq(ch,band));if(px<left-6||px>W-right+6)return;const b=strong.includes(ch);svg+=`<text x="${px.toFixed(1)}" y="167" text-anchor="middle" fill="${b?'var(--ink)':'var(--muted)'}" font-size="${b?13:12}" font-weight="${b?600:500}">${ch}</text>`;});
 svg+=`<line x1="${left}" x2="${W-right}" y1="${bottom}" y2="${bottom}" stroke="var(--faint)"/>`;
 const curves=[],labels=[];
 list.slice().sort((a,b)=>Number(a.bssid===conn.bssid)-Number(b.bssid===conn.bssid)||a.rssi-b.rssi).forEach(n=>{const mine=n.bssid===conn.bssid,color=mine?'var(--chart-current)':'var(--chart-neighbor)';
  C.spans(n).forEach(([lo,hi],k)=>{const a=x(lo),b=x(hi),mid=(a+b)/2,peak=y(n.rssi),span=b-a;
   curves.push(`<g clip-path="url(#plot)" class="network-curve" data-network="${esc(n.bssid)}" role="button" tabindex="0" aria-label="${T('networks.viewDetails',{ssid:esc(n.ssid||T('common.hiddenNetwork')),bssid:esc(n.bssid)})}"><path d="M${a.toFixed(1)},${bottom} C${(a+span*.2).toFixed(1)},${bottom} ${(a+span*.19).toFixed(1)},${peak.toFixed(1)} ${mid.toFixed(1)},${peak.toFixed(1)} C${(b-span*.19).toFixed(1)},${peak.toFixed(1)} ${(b-span*.2).toFixed(1)},${bottom} ${b.toFixed(1)},${bottom}Z" fill="${color}" fill-opacity="${mine?'.16':'.12'}" stroke="${color}" stroke-width="2"/></g>`);
   if(k===0)labels.push({n,mine,a,b,mid,peak});if(mine)boxes.push({x0:a,x1:b,y0:peak,y1:bottom});});});
 svg+=curves.join('');
 // Direct labels: the current connection is always labelled; the full-band view labels at most one more neighbour, other views label neighbours that do not overlap.
 labels.sort((p,q)=>Number(q.mine)-Number(p.mine)||q.n.rssi-p.n.rssi);let neighbours=0;
 labels.forEach(l=>{const name=(l.n.ssid||T('common.hiddenNetwork')).slice(0,16);
  if(l.mine){const detail=`${minus(l.n.rssi)} dBm${l.n.width?' · '+(l.n.width===8080?'80+80':l.n.width)+' MHz':''}`,w=Math.max(textWidth(name)+8,textWidth(detail)),ty=Math.max(top+12,l.peak-2);
   let tx=l.b+6,anchor='start';if(tx+w>W-right){tx=l.a-6;anchor='end';}if(anchor==='end'&&tx-w<left){tx=Math.max(left+w/2,Math.min(W-right-w/2,l.mid));anchor='middle';}
   const x0=anchor==='start'?tx:anchor==='end'?tx-w:tx-w/2;boxes.push({x0,x1:x0+w,y0:ty-12,y1:ty+17});
   svg+=`<text class="cjk" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="var(--ink)">${esc(name)}</text><text x="${tx.toFixed(1)}" y="${(ty+15).toFixed(1)}" text-anchor="${anchor}" font-size="13" fill="var(--muted)">${detail}</text>`;return;}
  if(fit&&neighbours>=1)return;const w=textWidth(name),ty=Math.max(top+10,l.peak-6),box={x0:l.mid-w/2,x1:l.mid+w/2,y0:ty-11,y1:ty+3};
  if(!free(box))return;boxes.push(box);neighbours++;svg+=`<text class="cjk" x="${l.mid.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(name)}</text>`;});
 if(!list.length)svg+=`<text class="cjk" x="${W/2}" y="86" text-anchor="middle" fill="var(--muted)" font-size="14">${T('channels.noRecentBand')}</text>`;
 const mine=list.find(n=>n.bssid===conn.bssid);
 return `<svg class="channel-svg${fit?' fit':''}" viewBox="0 0 ${W} ${H}"${fit?'':` style="min-width:${W}px;width:${W}px"`} role="group" aria-label="${T('channels.chartAria',{band,ssid:mine?T('channels.chartAriaMine',{ssid:esc(mine.ssid||T('common.currentNetwork')),channel:C.channel(mine.frequency),minus:minus(mine.rssi)}):'',value:pick?T('channels.chartAriaPick',{channel:pick.channel}):''})}">${svg}</svg>`;
}
function channelRecommendationCards(rank){
 if(!rank.length)return `<section class="empty-recommendations" aria-label="${T('channels.recommendation')}"><div><h2>${T('channels.waitBand',{band})}</h2><p>${T('channels.recommendLater')}</p></div><button class="secondary" data-action="scan">${T('scan.refresh')}</button></section>`;
 const s=channelSummary(rank,band,data.connection?.frequency),best=s.best,current=s.current,picks=rank.slice(0,2);
 const verdict=s.keep?[T('overview.keepChannel'),T('overview.channelLowest',{channel:best.channel})]:current?[T('channels.suggestSwitch',{channel:best.channel}),T('channels.lessThanCurrent',{channel:current.channel,pct:s.pct})]:[T('channels.lowestOn',{channel:best.channel}),T('channels.notOnBand')];
 const cols=(current&&!picks.includes(current)?[{n:current,label:T('common.current'),pick:false}]:[]).concat(picks.map((n,i)=>({n,label:i?T('channels.alternative'):T('channels.topPick'),pick:i===0})));
 const row=(label,format,numeric)=>`<tr><th scope="row">${label}</th>${cols.map(c=>`<td class="${[numeric?'num-cell':'',c.pick?'is-pick':''].join(' ').trim()}">${format(c.n)}</td>`).join('')}</tr>`;
 return `<section class="reco-hero${s.keep?' is-keep':''}" aria-label="${T('channels.recommendation')}"><div class="reco-top"><span>${T('channels.recommended')}</span><span class="reco-chip">${band} GHz · 20 MHz</span></div><div class="reco-main"><span class="reco-number">${best.channel}</span><div class="reco-verdict"><strong>${verdict[0]}</strong><span>${verdict[1]}</span></div></div></section>
  <section class="comparison-card"><table class="channel-comparison" aria-label="${T('channels.recommendBasis')}"><thead><tr><td>${T('channels.scanMetrics')}</td>${cols.map(c=>`<th scope="col" class="${c.pick?'is-pick':''}"><span>${c.label}</span><strong>${c.n.channel}</strong></th>`).join('')}</tr></thead>
  <tbody>${row(T('channels.overlappingAps'),n=>T('channels.neighborCount',{neighborCount:n.neighborCount}))}${row(T('channels.strongAps'),n=>T('channels.strongCount',{strongCount:n.strongCount}))}${row(T('channels.strongestNeighbour'),n=>n.strongestRssi===null?T('channels.notObserved'):String(n.strongestRssi).replace(/^-/,'−')+' dBm',true)}${row(T('channels.overlapIndex'),n=>n.score===0?'0':n.score<0.01?'&lt;0.01':n.score.toFixed(2),true)}</tbody></table>
  <p class="recommend-note"><span data-icon="info"></span><span>${T('channels.indexNote',{value:band==='2.4'?T('channels.candidates24'):T('channels.primaryOnly')})}</span></p></section>`;
}
// The overview suggestion and the channel page share one calculation so they always agree.
function channelSummary(rank,b,frequency){
 if(!rank.length)return null;
 const best=rank[0],current=C.band(frequency)===b?rank.find(n=>n.channel===C.channel(frequency))||null:null;
 return {best,current,keep:current===best,pct:current&&current!==best?Math.round((1-best.score/current.score)*100):null};
}
function channels(){
 const conn=data.connection||{},all=onlineNetworks().filter(n=>C.band(n.frequency)===band&&inChannelGroup(n)),list=all.filter(n=>!hiddenChannels.has(n.bssid)),rank=C.recommendations(onlineNetworks(),band,conn.bssid,conn.frequency),max=Math.max(0.000001,...rank.map(n=>n.score));
 const neighbours=list.filter(n=>n.bssid!==conn.bssid).length,hint=band==='6'||(band==='5'&&channelGroup==='low')?T('channels.swipe'):band==='5'&&channelGroup==='all'?T('channels.zoomHint'):'';
 return `<div class="segmented band-switch" role="group" aria-label="${T('channels.bandToAnalyze')}">${['2.4','5','6'].map(b=>`<button data-band="${b}" class="${b===band?'active':''}" aria-pressed="${b===band}">${b} GHz</button>`).join('')}</div>${channelRecommendationCards(rank)}<section class="card channel-chart-card"><div class="chart-head"><div><h2>${T('channels.neighbours')}</h2><small>${T('channels.recentCount',{length:list.length})}</small></div><button class="text-link" data-help="channel">${T('channels.howToRead')}</button></div>${band==='5'?`<div class="segmented zoom-switch" role="group" aria-label="${T('channels.range5')}">${[['all',T('channels.range5All')],['low',T('channels.range5Low')],['high',T('channels.range5High')]].map(([k,t])=>`<button data-channel-group="${k}" class="${channelGroup===k?'active':''}" aria-pressed="${channelGroup===k}">${t}</button>`).join('')}</div>`:''}<details class="channel-selector"><summary>${T('channels.showing',{length:list.length,length2:all.length})}</summary><div class="pro-actions"><button class="secondary" data-channel-all="show">${T('channels.selectAll')}</button><button class="secondary" data-channel-all="hide">${T('channels.hideAll')}</button></div>${all.map(n=>`<label><input type="checkbox" data-channel-visible="${esc(n.bssid)}" ${hiddenChannels.has(n.bssid)?'':'checked'}> ${esc(n.ssid||T('common.hiddenNetwork'))} · ${esc(n.bssid)}</label>`).join('')}</details><div class="chart-frame">${channelChart(list,rank.slice(0,2))}</div><div class="chart-key"><span><i class="key-current"></i>${T('common.currentConnection')}</span><span><i class="key-neighbor"></i>${T('channels.nearbyApsCount',{neighbours})}</span>${rank.length?`<span><i class="key-reco"></i>${T('channels.recommended')}</span>`:''}${hint?`<span class="key-hint">${hint}</span>`:''}</div><div class="chart-caption"><span data-icon="info"></span>${T('channels.chartHelp')}</div><div class="channel-legend">${list.map(n=>`<button class="legend-network" data-network="${esc(n.bssid)}" aria-label="${T('networks.viewDetails',{ssid:esc(n.ssid||T('common.hiddenNetwork')),bssid:esc(n.bssid)})}"><i class="legend-dot${n.bssid===conn.bssid?' is-current':''}"></i><span>${esc(n.ssid||T('common.hiddenNetwork'))}<small>${esc(n.bssid)}${n.bssid===conn.bssid?` ${T('channels.currentSuffix')}`:''}</small></span><span>›</span></button>`).join('')}</div></section><div class="channel-bottom"><section class="card"><div class="card-title"><h2>${T('channels.relativeOverlap')}</h2><span class="small-label">${T('channels.shorterLess')}</span></div>${rank.length?rank.slice(0,6).map((n,i)=>`<div class="rank-row${i===0?' is-best':''}"><span class="rank-number">0${i+1}</span><span>${T('channels.channelN',{channel:n.channel})}</span><div class="rank-track"><span style="width:${n.score/max*100}%"></span></div><small>${n.score===0?T('channels.noOverlapSeen'):T('channels.relativeValue',{value:n.score<0.01?'<0.01':n.score.toFixed(2)})}</small></div>`).join(''):`<div class="empty">${T('channels.compareAfterScan')}</div>`}</section><section class="card"><div class="card-title"><h2>${T('channels.tipsTitle')}</h2><span data-icon="book"></span></div><ol class="explain-list"><li>${T('channels.tip1')}</li><li>${T('channels.tip2')}</li><li>${T('channels.tip3')}</li><li>${T('channels.tip4')}</li></ol><div class="chart-caption">${T('channels.tip5')}</div></section></div>`;
}
function bandCount(b){return (data.networks||[]).filter(n=>b==='all'||C.band(n.frequency)===b).length;}
function filterLabel(b){return `${b==='all'?T('common.all'):b+' GHz'} <span class="seg-count">${bandCount(b)}</span>`;}
function networks(){
 return `<div class="segmented band-switch net-filter" role="group" aria-label="${T('networks.bandFilter')}">${['all','2.4','5','6'].map(b=>`<button data-filter="${b}" class="${b===networkBand?'active':''}" aria-pressed="${b===networkBand}">${filterLabel(b)}</button>`).join('')}</div><div class="search-row"><label class="search-field">${icon('search')}<input id="search" class="search" type="search" aria-label="${T('networks.searchLabel')}" placeholder="${T('networks.searchPlaceholder')}" value="${esc(search)}" autocomplete="off"></label><select id="sort" class="sort" aria-label="${T('networks.sortLabel')}"><option value="signal" ${sort==='signal'?'selected':''}>${T('networks.sortSignal')}</option><option value="name" ${sort==='name'?'selected':''}>${T('common.name')}</option><option value="channel" ${sort==='channel'?'selected':''}>${T('common.channel')}</option></select></div><div id="network-list">${filteredNetworks()}</div><div class="chart-caption"><span data-icon="info"></span>${T('networks.help')}</div>`;
}
function filteredNetworks(){
 const all=data.networks||[],list=all.filter(n=>(networkBand==='all'||C.band(n.frequency)===networkBand)&&((n.ssid||'')+' '+n.bssid).toLowerCase().includes(search.toLowerCase())).sort((a,b)=>sort==='name'?(a.ssid||'').localeCompare(b.ssid||'','zh'):sort==='channel'?(C.channel(a.frequency)||0)-(C.channel(b.frequency)||0):b.rssi-a.rssi);
 const ages=all.map(n=>n.ageMs).filter(Number.isFinite),scanned=data.sampleTime&&ages.length?I18N.time(data.sampleTime-Math.min(...ages),{hour12:false,hour:'2-digit',minute:'2-digit'}):'';
 const meta=T('networks.showingCount',{length:list.length,value:list.length!==all.length?` ${T('networks.ofTotal',{length:all.length})}`:'',value2:scanned?` ${T('networks.scannedAt',{scanned})}`:''});
 return `<p class="list-meta" aria-live="polite">${meta}</p><section class="list-card" aria-label="${T('networks.listAria')}">${networkRows(list)}</section>`;
}
function learn(){return `<div class="learn-grid">${Object.entries(glossary()).map(([key,g],i)=>`<article class="card learn-card"><span class="eyebrow">0${i+1} / ${esc(g[2])}</span><h2>${g[0]}</h2><p>${g[1]}</p><small>${g[3]}</small></article>`).join('')}</div>`;}
function showSheet(html){detailContext=null;$('#sheet').classList.remove('wifi-detail-sheet');$('#sheet-body').innerHTML=html;hydrate();if(!$('#sheet').open){$('#sheet').showModal();$('#sheet').focus();}}
// The details tab bar is sticky; while it is stuck it gets a band in the sheet's colour above it (style.css).
function stickTabs(){const sheet=$('#sheet'),tabs=sheet.querySelector('.detail-tabs');if(!tabs)return;const limit=parseFloat(getComputedStyle(tabs).top)||0,pad=parseFloat(getComputedStyle(sheet).paddingTop)||0;tabs.classList.toggle('stuck',sheet.scrollTop>0&&tabs.getBoundingClientRect().top-sheet.getBoundingClientRect().top-sheet.clientTop<=pad+limit+1);}
$('#sheet').addEventListener('scroll',stickTabs,{passive:true});
function details(n,current=false,keepTab=false){
 detailContext={bssid:S.key(n.bssid),seed:n};if(!keepTab)detailTab='info';renderDetails(true);
}
function selectedDetail(){return S.resolve(data,detailContext.bssid,detailContext.seed);}
function detailChoices(){return S.choices(data,detailContext?.seed);}
function changeDetail(bssid){const item=detailChoices().find(n=>S.key(n.bssid)===S.key(bssid));if(item)details(item,false,true);}
function updateDetailPicker(n,live){
 const list=detailChoices(),select=$('#detail-network'),id=S.key(n.bssid),index=list.findIndex(x=>S.key(x.bssid)===id);
 const options=list.map(x=>`<option value="${esc(S.key(x.bssid))}">${esc(x.ssid||T('common.hiddenNameNetwork'))} · ${C.band(x.frequency)||'?'} GHz · ${esc(x.bssid)}</option>`).join('')||`<option value="">${T('details.noAps')}</option>`;
 // Avoid rebuilding a native dropdown on each 3-second signal refresh.
 if(select.dataset.options!==options){select.innerHTML=options;select.dataset.options=options;}
 select.value=id;select.disabled=!list.length;
 $('#detail-position').textContent=index<0?T('details.noneSelected'):`${index+1} / ${list.length}`;
 document.querySelectorAll('[data-detail-step]').forEach(b=>b.disabled=list.length<2);
 $('#sheet-body .detail-identity h2').textContent=n.ssid||T('common.hiddenNameNetwork');
 $('#sheet-body .detail-identity p').textContent=n.bssid||T('common.bssidPending');
 $('#sheet-body .detail-identity .pill').textContent=demo?T('common.sampleData'):live?T('common.currentConnection'):T('common.scanRecord');
}
function detailCode(code){return WifiDetails.term(code);}
// Values that say a field is missing or still pending are shown muted.
const unavailableValue=I18N.matcher(['common.notAvailable','details.noPerPacket','details.notConnectedAp','details.noTpc','details.noPunctureMap','details.noEirp','details.noMldAddress','details.deferredHelp','adv.waitLinkSpeed','adv.waitMcs','details.waitIe','details.waitMlCaps','channels.waitBand','common.waitingConnection','common.waitingScan','field.waitValidSample','field.waitingRun','footer.waiting','health.waitScanInfo','roamv.waitWifi','suite.iperfIncomplete','suite.waitFirstPing','video.waitRssi'],true);
function advancedGroups(groups){
 const rows=items=>items.map(r=>`<div class="advanced-row ${r.estimate?'estimated-row':''}"><dt>${esc(r.label)}${detailCode(r.code)&&detailCode(r.code).toLowerCase()!==String(r.label).toLowerCase()?`<small>${esc(detailCode(r.code))}</small>`:''}</dt><dd class="${unavailableValue(r.value)?'unavailable':''}">${esc(r.value)}${r.note?`<details class="field-explanation"><summary>${T('common.notes')}</summary><span>${esc(r.note)}</span></details>`:''}</dd></div>`).join('');
 return groups.map(g=>{const deferred=g.rows.filter(r=>r.deferred);return `<section class="detail-group"><h3>${esc(g.name)}</h3><p>${esc(g.description)}</p><dl>${rows(g.rows.filter(r=>!r.deferred))}</dl>${deferred.length?`<details class="unreported-fields"><summary>${T('details.deferred',{length:deferred.length})}</summary><p>${T('details.deferredHelp')}</p><dl>${rows(deferred)}</dl></details>`:''}</section>`;}).join('');
}
function renderDetails(initial=false,resetPanel=false){
 if(!detailContext)return;
 const {n,live,recordMissing}=selectedDetail(),m=WifiDetails.model(n,live,data.networks),body=$('#sheet-body'),sheet=$('#sheet'),scroll=sheet.scrollTop;
 if(initial){
 body.innerHTML=`<div class="detail-identity"><div><h2>${esc(n.ssid||T('common.hiddenNameNetwork'))}</h2><p>${esc(n.bssid||T('common.bssidPending'))}</p></div><span class="pill">${demo?T('common.sampleData'):live?T('common.currentConnection'):T('common.scanRecord')}</span></div><div class="detail-picker"><div class="detail-picker-row"><button class="icon-button" data-detail-step="-1" aria-label="${T('details.prevAp')}">${icon('back')}</button><select id="detail-network" aria-label="${T('details.chooseNetwork')}"></select><span id="detail-position" class="detail-count"></span><button class="icon-button" data-detail-step="1" aria-label="${T('details.nextAp')}">${icon('chevron')}</button></div><p>${T('details.switchViewOnly')}</p></div><div class="detail-tabs" role="tablist" aria-label="${T('details.tabsAria')}">${[['info',T('details.tabInfo'),'INFO'],['oper',T('details.tabOper'),'OPER'],['mlo',T('details.tabMlo'),'MLO']].map(([id,label,en])=>`<button id="tab-${id}" role="tab" data-detail-tab="${id}" aria-controls="details-panel">${label}<small>${en}</small></button>`).join('')}</div><div id="details-panel" role="tabpanel"></div><div class="sheet-actions detail-actions"><button class="primary" data-action="share-details">${T('details.exportGroup')}</button><button class="secondary" data-action="wifi-settings">${T('details.wifiSettings')}</button></div>`;
 sheet.classList.add('wifi-detail-sheet');if(!sheet.open){sheet.showModal();sheet.focus();}stickTabs();
 }
 document.querySelectorAll('[data-detail-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.detailTab===detailTab);b.setAttribute('aria-selected',b.dataset.detailTab===detailTab);b.tabIndex=b.dataset.detailTab===detailTab?0:-1;});
 const panel=$('#details-panel');panel.setAttribute('aria-labelledby','tab-'+detailTab);
 const openNotes=initial||resetPanel?[]:Array.from(panel.querySelectorAll('details')).map((d,i)=>d.open?i:-1).filter(i=>i>=0);
 updateDetailPicker(n,live);
 panel.innerHTML=`<div class="detail-source"><i class="dot"></i>${demo?T('details.demoNote'):live?T('details.sourcesNote'):recordMissing?T('details.keptRecord'):T('details.scanInfo',{ageMs:Number.isFinite(n.ageMs)?T('common.secondsAgo',{ageMs:Math.round(n.ageMs/1000)}):T('details.ageUnknown')})}</div>`+advancedGroups(m[detailTab])+(detailTab==='info'?`<p class="detail-footnote">${esc(m.note)}</p>`:'')+(detailTab==='mlo'?`<section class="detail-group"><h3>${T('details.affiliatedLinks')}</h3><p>${T('details.tapBssid')}</p>${m.links.length?m.links.map(l=>`<button class="mlo-link" data-linked-bssid="${esc(l.bssid||'')}" data-link-id="${l.id}"><span class="link-number">${l.id}</span><span class="link-description"><strong>${T('details.linkBand',{id:l.id,band:esc(l.band?l.band+' GHz':T('overview.bandPending'))})}</strong><span>${esc(l.bssid||T('details.linkAddressMissing'))}</span><small>${esc(l.state||T('details.linkStateMissing'))}${l.channel?` ${T('details.linkChannel',{channel:l.channel})}`:''}${C.validRssi(l.rssi)?' · '+l.rssi+' dBm':''}</small>${l.rxSpeed||l.txSpeed?`<small>${T('details.linkRxTx',{rxSpeed:l.rxSpeed||'—',txSpeed:l.txSpeed||'—'})}</small>`:''}</span><span>›</span></button>`).join(''):`<div class="empty">${T('details.noLinks')}<br>${T('details.noZeroInference')}</div>`}</section>`:'');
 openNotes.forEach(i=>{const d=panel.querySelectorAll('details')[i];if(d)d.open=true;});
 sheet.scrollTop=initial||resetPanel?0:scroll;hydrate();
}
function settings(){const follow=WifiAppearance.mode()==='system',dark=WifiAppearance.dark();showSheet(`<h2>${T('settings.appearanceIntro')}</h2><div class="setting-row appearance-row"><div><h3>${T('settings.dark')}</h3><p id="appearance-hint">${follow?T('settings.followSystemHint'):T('settings.manualHint')}</p></div><div class="appearance-controls"><label><span>${T('settings.manualDark')}</span><button class="switch ${dark?'on':''}" role="switch" aria-checked="${dark}" aria-label="${T('settings.dark')}" data-action="theme" ${follow?'disabled':''}></button></label><label><span>${T('settings.followSystem')}</span><button class="switch ${follow?'on':''}" role="switch" aria-checked="${follow}" aria-label="${T('settings.followSystem')}" data-action="theme-system"></button></label></div></div>${languageRow()}<div class="setting-row"><div><h3>${T('settings.scanPermissions')}</h3><p>${T('settings.scanNote')}</p><p class="setting-tip">${T('settings.scanThrottle')}</p></div><button class="secondary" data-action="app-settings">${T('settings.systemSettings')}</button></div><div class="setting-row" id="settings-author"><div><h3>${T('settings.author')}</h3><p>${T('settings.coolapk')}</p></div></div><p>${T('settings.versionLine')}<br>${T('settings.tagline')}<br>${T('settings.privacy')}</p>`);}
// Language: "follow system" plus each language written in itself. The choice applies at once and is stored as chosen.
function languageRow(){const choice=I18N.choice(),hint=choice==='system'?T('settings.languageSystemHint',{language:I18N.names[I18N.language()]}):T('settings.languageHint');return `<div class="setting-row language-row"><div><h3 id="language-label">${T('settings.language')}</h3><p>${esc(hint)}</p></div><select class="language-select" data-language-select aria-labelledby="language-label">${['system'].concat(I18N.languages).map(v=>`<option value="${v}"${v===choice?' selected':''}${v==='system'?'':` lang="${v}"`}>${v==='system'?T('settings.followSystem'):I18N.names[v]}</option>`).join('')}</select></div>`;}
function syncAppearanceSettings(){const follow=WifiAppearance.mode()==='system',dark=WifiAppearance.dark();for(const [action,on] of [['theme',dark],['theme-system',follow]]){const b=document.querySelector('[data-action="'+action+'"]');if(b){b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));if(action==='theme')b.disabled=follow;}}const hint=document.querySelector('#appearance-hint');if(hint)hint.textContent=follow?T('settings.followSystemHint'):T('settings.manualHint');}
window.addEventListener('appearance-change',syncAppearanceSettings);
window.addEventListener('appearance-storage-error',()=>toast(T('settings.appearanceNotSaved')));
window.addEventListener('language-storage-error',()=>toast(T('settings.languageNotSaved')));
document.addEventListener('change',e=>{if(e.target.matches&&e.target.matches('[data-language-select]'))I18N.setChoice(e.target.value);});

function toast(s){$('#toast').textContent=s;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500);}
function makeReport(){const c=data.connection||{};return T('report.network',{value:demo?T('report.sourceSample'):T('report.sourceDevice'),value2:I18N.dateTime(new Date()),ssid:c.ssid||T('common.notConnected'),rssi:C.validRssi(c.rssi)?c.rssi+' dBm':T('common.pending'),linkSpeed:c.linkSpeed>0?c.linkSpeed+' Mbps':T('common.pending'),ip:c.ip||T('common.pending')})+(data.networks||[]).map(n=>T('report.networkRow',{ssid:n.ssid||T('common.hiddenNetwork'),bssid:n.bssid,rssi:n.rssi,band:C.band(n.frequency),channel:C.channel(n.frequency),value:n.width===8080?'80+80':n.width||'?',security:C.security(n.capabilities),ageMs:Math.round(n.ageMs/1000)})).join('\n');}
let pendingDetailReport='';
function exportReport(){exportText(makeReport());}
function exportText(report){if(native){Android.share(report);return;}const blob=new Blob([report],{type:'text/plain;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=T('report.sampleFile');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast(T('report.sampleExported'));}
function resetHistory(){history=[];lastSample=0;selectedId=null;}
document.addEventListener('click',e=>{
 if(e.target.closest('[data-pro-tool],[data-pro-recent]')&&!Pro.busy())Field.leave();
 if(ReportsDesk.click(e)||Suite.click(e)||Field.click(e)||Extra.click(e)||Pro.click(e))return;
 const cg=e.target.closest('[data-channel-group]');if(cg){channelGroup=cg.dataset.channelGroup;render(true);return;}
 const ca=e.target.closest('[data-channel-all]');if(ca){const ns=onlineNetworks().filter(n=>C.band(n.frequency)===band);if(ca.dataset.channelAll==='show')ns.forEach(n=>hiddenChannels.delete(n.bssid));else ns.forEach(n=>hiddenChannels.add(n.bssid));render(true);return;}
 const step=e.target.closest('[data-detail-step]');if(step&&detailContext){const list=detailChoices(),i=list.findIndex(n=>S.key(n.bssid)===detailContext.bssid);if(list.length){changeDetail(list[(i+Number(step.dataset.detailStep)+list.length)%list.length].bssid);$('[data-detail-step="'+step.dataset.detailStep+'"]').focus();}return;}
 const dt=e.target.closest('[data-detail-tab]');if(dt){detailTab=dt.dataset.detailTab;renderDetails(false,true);dt.focus();return;}
 const link=e.target.closest('[data-linked-bssid]');if(link){const bssid=link.dataset.linkedBssid;if(!bssid){toast(T('details.linkNoBssid'));return;}const item=(data.networks||[]).find(n=>n.bssid===bssid);if(item){details(item);return;}const {n}=selectedDetail(),l=WifiDetails.model(n,false).links.find(l=>l.bssid===bssid);details({ssid:T('details.linkTitle',{linkId:link.dataset.linkId}),bssid,frequency:l?.band&&l.channel?C.freq(l.channel,l.band):null,iesStatus:'missing'});toast(T('details.linkNotScanned'));return;}
 const p=e.target.closest('[data-page]');if(p){Field.leave();e.preventDefault();page=p.dataset.page;if(p.dataset.channelBand)band=p.dataset.channelBand;render();window.scrollTo(0,0);return;}
 const b=e.target.closest('[data-band]');if(b){band=b.dataset.band;render();return;}
 const f=e.target.closest('[data-filter]');if(f){networkBand=f.dataset.filter;render();return;}
 const h=e.target.closest('[data-help]');if(h){const g=glossary()[h.dataset.help];showSheet(`<h2>${g[0]}</h2><span class="pill">${g[2]}</span><p>${g[1]}</p><div class="hint-card"><p>${g[3]}</p></div>`);return;}
 const n=e.target.closest('[data-network]');if(n){const item=S.choices(data).find(x=>S.key(x.bssid)===S.key(n.dataset.network));if(item)details(item);return;}
 const a=e.target.closest('[data-action]');if(!a)return;
 switch(a.dataset.action){
 case 'close':detailContext=null;$('#sheet').close();break;
 case 'tool-back':toolBack();break;
 case 'connection':details(data.connection||{},true);break;
 case 'settings':settings();break;
 case 'roam-start':startRoam();break;
 case 'roam-stop':stopRoam();break;
 case 'roam-export':if(roamSession&&!roamSession.running){showSheet(`<h2>${T('export.roamTitle')}</h2><p>${T('export.roamBody')}</p><div class="sheet-actions"><button class="primary" data-action="confirm-roam-export">${T('export.confirm')}</button><button class="secondary" data-action="close">${T('common.cancel')}</button></div>`);}break;
 case 'confirm-roam-export':$('#sheet').close();exportText(WifiRoaming.report(roamSession));break;
 case 'theme':if(WifiAppearance.mode()!=='system'){WifiAppearance.setMode(WifiAppearance.dark()?'light':'dark');syncAppearanceSettings();}break;
 case 'theme-system':WifiAppearance.setMode(WifiAppearance.mode()==='system'?(WifiAppearance.dark()?'dark':'light'):'system');syncAppearanceSettings();break;
 case 'scan':if(native)Android.scan();else toast(T('common.scanInAppDot'));break;
 case 'permission':if(native)Android.requestPermissions();break;
 case 'wifi-settings':case 'location-settings':case 'app-settings':if(native)Android.openSettings(a.dataset.action);else toast(T('common.settingsInApp'));break;
 case 'share-details':{const {n,live}=selectedDetail();pendingDetailReport=T('report.detailsHeader',{value:demo?T('common.sampleData'):T('report.sourcePhone'),ssid:n.ssid||T('common.hiddenNetwork'),report:WifiDetails.report(n,live)});showSheet(`<h2>${T('export.detailsTitle')}</h2><p>${T('export.detailsBody')}</p><div class="sheet-actions"><button class="primary" data-action="confirm-share-details">${T('export.confirm')}</button><button class="secondary" data-action="close">${T('common.cancel')}</button></div>`);break;}
 case 'confirm-share-details':$('#sheet').close();exportText(pendingDetailReport);pendingDetailReport='';break;
 case 'share':showSheet(`<h2>${T('export.reportTitle')}</h2><p>${T('export.reportBody')}</p><div class="sheet-actions"><button class="primary" data-action="confirm-share">${T('export.confirm')}</button><button class="secondary" data-action="close">${T('common.cancel')}</button></div>`);break;
 case 'confirm-share':$('#sheet').close();exportReport();break;
 }
});
document.addEventListener('input',e=>{if(ReportsDesk.input(e)||Suite.input(e)||Field.input(e)||Extra.input(e)||Pro.input(e))return;if(e.target.id==='roam-target'){roamConfig.target=e.target.value;return;}if(e.target.id==='search'){search=e.target.value;$('#network-list').innerHTML=filteredNetworks();hydrate();}});
document.addEventListener('change',e=>{if(Suite.change(e)||Field.change(e)||Extra.change(e)||Pro.change(e))return;if(e.target.dataset.channelVisible){if(e.target.checked)hiddenChannels.delete(e.target.dataset.channelVisible);else hiddenChannels.add(e.target.dataset.channelVisible);render(true);return;}if(e.target.id==='roam-interval'){roamConfig.interval=Number(e.target.value);return;}if(e.target.id==='detail-network'){changeDetail(e.target.value);$('#detail-network').focus();return;}if(e.target.id==='sort'){sort=e.target.value;$('#network-list').innerHTML=filteredNetworks();hydrate();}});
$('#sheet').addEventListener('click',e=>{if(e.target===$('#sheet')){const r=$('#sheet').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#sheet').close();}});
window.onNativeData=function(next){
 if(demo)return;data=next;Field.data();const n=data.connection||{};
 if(selectedId!==n.bssid){history=[];selectedId=n.bssid;lastSample=0;}
 if(!n.connected){history=[];lastSample=0;}
 if(n.connected&&C.validRssi(n.rssi)&&Date.now()-lastSample>=2500){history.push({r:n.rssi,t:Date.now()});history=history.slice(-30);lastSample=Date.now();}
 if(page==='roaming'){renderBanner();}else if(page==='professional'){renderBanner();if(Suite.isHealth())render(true);}else if(page==='networks'){renderBanner();$('#network-list').innerHTML=filteredNetworks();document.querySelectorAll('[data-filter]').forEach(b=>b.innerHTML=filterLabel(b.dataset.filter));hydrate();}else render(true);
 if(detailContext&&$('#sheet').open)renderDetails(false);
};
window.onNativeError=s=>toast(s);
$('#sheet').addEventListener('close',()=>{detailContext=null;});
document.addEventListener('keydown',e=>{if(e.target.matches('g[data-network]')&&['Enter',' '].includes(e.key)){e.preventDefault();const n=S.choices(data).find(x=>S.key(x.bssid)===S.key(e.target.dataset.network));if(n)details(n);return;}if(e.target.matches('[data-detail-tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const tabs=['info','oper','mlo'];const i=tabs.indexOf(detailTab);detailTab=e.key==='Home'?'info':e.key==='End'?'mlo':tabs[(i+(e.key==='ArrowRight'?1:2))%3];renderDetails(false,true);$('#tab-'+detailTab).focus();}});
window.addEventListener('history-error',()=>toast(T('history.saveFailed')));
window.appBack=()=>{if(window.WifiUI&&WifiUI.closeOpen())return;if($('#sheet').open){$('#sheet').close();return;}if(page==='learn'){page='professional';render();window.scrollTo(0,0);return;}if(page==='professional'&&Pro.back())return;if(page!=='overview'){Field.leave();page='overview';render();return;}if(native)Android.minimize();};
// Language: static markup first, then re-render everything that is on screen when the user or the system changes it.
I18N.translateDom();
window.addEventListener('language-change',()=>{render(true);const sheet=$('#sheet');if(sheet.open){if(detailContext)renderDetails(true);else if(document.querySelector('#settings-author'))settings();}});
resetHistory();render();if(native)Android.refresh();
