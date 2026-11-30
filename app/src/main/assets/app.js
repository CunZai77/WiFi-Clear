'use strict';
const C=WifiCore, $=s=>document.querySelector(s), esc=C.escape;
const icons={roam:'M4 6h11l-3-3M20 18H9l3 3M17 8a4 4 0 0 1 0 8M7 16a4 4 0 0 1 0-8',wifi:'M2 8.5a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 15.5a5.5 5.5 0 0 1 7 0M12 19h.01',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',chart:'M3 20V4M3 20h18M5 17c3 0 3-10 6-10s3 10 6 10M13 17c2 0 3-6 5-6s2 6 4 6',radar:'M20 12a8 8 0 1 1-8-8M12 8a4 4 0 1 0 4 4M12 12l8-8M17 3l4 0 0 4',book:'M12 5v15M12 5C8 2 3 3 3 3v15s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2',shield:'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',refresh:'M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1',share:'M12 15V3M8 7l4-4 4 4M5 13v7h14v-7',arrow:'M5 12h14M14 7l5 5-5 5',info:'M12 11v6M12 7h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',check:'M5 12l4 4L19 6',bolt:'M13 2L4 14h7l-1 8 10-13h-7z',location:'M12 21s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12M12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6',chevron:'M9 6l6 6-6 6',back:'M15 6l-6 6 6 6',search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4',history:'M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2'};
function icon(name){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.info}"/></svg>`;}
function hydrate(){document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));}
const native=!!window.Android;
const demo=false; // Production data only; historical reports retain their original labels.
let page='overview', band='2.4', networkBand='all', search='', sort='signal', history=[], lastSample=0, toastTimer, selectedId=null;
let detailContext=null,detailTab='info';
const S=WifiSelection;
const R=WifiRoaming;
const Pro=WifiProfessionalUI.create({data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},roamingBusy:()=>!!roamSession?.running||roamPending,exportText,showSheet,navigate:p=>{page=p;render();window.scrollTo(0,0);},scan:()=>{if(native&&!demo)Android.scan();else toast('请在手机应用中扫描真实网络');}});
const Extra=WifiVideoTools.create({openTool:(id,target)=>{Suite.openTarget(target);Pro.openTool(id,target);},data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},otherBusy:()=>Pro.busy()||!!roamSession?.running||roamPending,scan:()=>{if(native&&!demo)Android.scan();},navigate:p=>{page=p;render();},manual:()=>{Pro.click({target:{closest:selector=>selector==='[data-pro-tool]'?{dataset:{proTool:'coverage'}}:null}});}});
const Field=WifiFieldworkUI.create({data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},otherBusy:()=>Suite.busy()||Extra.busy()||Pro.localBusy()||!!roamSession?.running||roamPending,scan:()=>{if(native&&!demo)Android.scan();else toast('请在手机应用中扫描真实网络');},showSheet,details,arView:()=>Extra.detail('survey')});
const Suite=WifiSuiteUI.create({data:()=>data,demo:()=>demo,toast,render:()=>{if(page==='professional')render(true);},otherBusy:()=>Pro.localBusy()||Extra.busy()||Field.busy()||!!roamSession?.running||roamPending});window.ReportsDesk=WifiReports.create({demo:()=>demo,toast,title:id=>WifiProfessional.tools.find(t=>t.id===id)?.title||(id==='roaming'?'漫游测试（历史记录）':id),render:()=>{if(page==='professional')render(true);}});window.ProSuite=Suite;window.onSuiteEvent=e=>Suite.onEvent(e);window.onSuiteFailed=()=>Suite.failed();
window.FieldDesk=Field;window.onPlanImage=s=>Field.adoptImage(s);window.onFieldHidden=()=>{Field.hidden();Suite.hidden();};
document.addEventListener('pointerdown',e=>Field.pointerDown(e));document.addEventListener('pointerup',e=>Field.pointerUp(e));
window.VideoExtras=Extra;window.onSurveyResult=r=>Extra.onSurvey(r);window.onSurveyHistory=reports=>Extra.onHistory(reports);
window.onProEvent=e=>{if(!Field.onEvent(e)&&!Extra.onEvent(e))Pro.onEvent(e);};window.onProFailed=()=>{Pro.failed();Extra.failed();Field.failed();};window.onMacResult=r=>{Pro.macResult(r);Suite.macResult(r);};
let roamSession=null,roamPending=false,roamTimer=null,roamTick=0;
const roamConfig={target:'',interval:1000};
try{roamSession=R.restore(JSON.parse(localStorage.getItem('roam-last')||'null'));}catch(e){}
function updateRoam(){if(page==='roaming')render(true);}
function saveRoam(){if(roamSession)try{localStorage.setItem('roam-last',JSON.stringify(roamSession));}catch(e){toast('本地空间不足，请导出结果保存。');}}
window.onRoamStartFailed=()=>{roamPending=false;updateRoam();};
window.onRoamEvent=e=>{if(demo)return;roamPending=false;if(e.type==='start')roamSession=R.create(e);else R.accept(roamSession,e);if(e.type==='stop')saveRoam();updateRoam();};
function startRoam(){
 if(Pro.busy()||Extra.busy()){toast('请先停止专业工具测试');return;}
 if(roamSession?.running||roamPending)return;
 const target=roamConfig.target.trim()||data.connection?.gateway||'';if(!R.validTarget(target)){toast('请输入单个有效 IPv4 地址，例如当前路由器网关。');return;}
 roamConfig.target=target;
 if(!native){toast('请在手机应用中运行网络测试。');return;}
 if(!data.connection?.connected){toast('请先连接要测试的 Wi-Fi。');return;}
 roamPending=true;updateRoam();Android.startRoaming(target,roamConfig.interval);
}
function stopRoam(){if(native)Android.stopRoaming();}
document.addEventListener('visibilitychange',()=>{if(document.hidden){Pro.hidden();Extra.hidden();Field.hidden();}});
let data={networks:[],connection:{},scanState:native?'loading':'unavailable'};
const titles={
 overview:['连接概览','查看当前连接的信号、速率与信道。'],
 channels:['信道分析','比较推荐信道，再查看附近热点的频谱分布。'],
 networks:['附近网络','按信号或频段筛选热点，点开可查看连接参数。'],
 professional:['专业工具箱','选择测试工具，或查看已保存的报告。'],
 roaming:['漫游测试','走动时记录热点切换、信号和延迟。'],
 learn:['看懂参数','查看无线网络指标的含义和参考范围。']
};
const glossary={
 signal:['信号强度','手机听到路由器的“声音”有多大。数字越接近 0，信号越强：−45 dBm 比 −75 dBm 强。','RSSI / dBm','参考：−50 以上很强；−60 以上良好；−70 以下需留意。信号好不代表上网一定快。'],
 band:['频段','Wi-Fi 使用的频率范围。2.4 GHz 通常更适合远距离；5 GHz 通常速度更高；6 GHz 需要手机、路由器和所在地区都支持。','2.4 / 5 / 6 GHz','隔墙多先试 2.4 GHz，离路由器近可以优先试 5 GHz。'],
 channel:['信道','可以把频段想成一条路，信道就是路上的车道。多个网络占用重叠的车道，可能需要轮流发送数据。','Channel','信道图是扫描到的信号分布，不是实时流量或实际空口忙碌率。'],
 width:['信道宽度','一个网络占用多宽的频率范围。宽度更大有机会提高连接速率，但也更容易与附近网络重叠。','20 / 40 / 80 / 160 / 320 MHz','2.4 GHz 周围网络多时，可以尝试 20 MHz；更宽不一定更好。'],
 speed:['连接速率','手机与路由器协商的物理连接速率，并非下载速度。实际网速还受宽带、干扰、服务器和设备影响。','Link speed / Mbps','1201 Mbps 连接速率不等于 1201 Mbps 实际网速；本应用不把它当作测速结果。'],
 security:['加密方式','网络保护无线通信的方式。WPA3 较新，WPA2 也很常见；开放网络没有 Wi-Fi 密码加密。','WPA2 / WPA3 / OWE','“增强开放”使用 OWE 加密，但不验证热点身份。加密方式不代表网络可信度。'],
 bssid:['热点标识','路由器某个无线接口的标识。相同网络名称可能对应不同热点，例如家里的多个 Mesh 节点。','BSSID','网络名称叫 SSID；热点标识叫 BSSID。网络名一样，不代表是同一个热点。'],
 ip:['本机地址','手机在当前局域网中的地址。网关一般是路由器地址；DNS 负责把网站名称解析为网络地址。','IP / Gateway / DNS','这些是当前 Wi-Fi 的本地连接信息，不是你的公网地址。']};
Object.assign(glossary,{"ping": ["Ping 与 RTT", "向一个设备发小探测包，量一趟来回用了多久。RTT 单位 ms；数值小通常反应快。", "Ping / RTT", "网关 Ping 正常只说明手机到路由器畅通，不证明互联网正常。"], "loss": ["丢包率", "发出的探测包有多少没收到回复。发 100 个、回复 98 个，未响应率就是 2%。", "Packet Loss", "路由器可能限制 Ping 回复；结合连续多次测试和实际业务判断。"], "jitter": ["抖动", "每次网络延迟上下变化的程度，像车辆时快时慢。视频通话和游戏更在意稳定性。", "Jitter", "平均延迟低但抖动大，也可能时不时卡一下。"], "iperf": ["内网吞吐测速", "让手机与同一局域网的电脑真实传输数据，测 Wi-Fi 与内网链路的能力。", "iPerf3 / Throughput", "电脑运行 iperf3 -s；手机填电脑 IP 和端口 5201。这不是宽带网速。"], "units": ["Mbps 与 MB/s", "小写 b 是比特，大写 B 是字节。8 bit = 1 Byte，因此 80 Mbps 理论相当于 10 MB/s。", "Mbps / MB/s", "文件下载显示 MB/s 时，先乘 8 再和 Mbps 比；实际还存在协议开销。"], "duplex": ["上行、下行与并发流", "上行是手机发到服务器，下行是服务器发到手机；并发流是同时传输的连接数。", "Upload / Download / Streams", "先用 1 条流，再试多条；更多流不一定更快。"], "tcp": ["TCP 与 UDP", "TCP 像有签收、会补寄的快递；UDP 像实时广播，发送后不负责补齐。", "TCP / UDP", "端口扫描的 TCP 开放，不代表相同端口的 UDP 也开放。"], "port": ["端口与服务", "IP 找到设备，端口找到设备上的某个服务，例如 SSH 常用 22、Telnet 常用 23。", "Port", "端口开放只说明有响应服务，不足以认定设备型号或是不是摄像头。"], "cidr": ["子网掩码与 CIDR", "规定哪些 IP 属于同一个局域网。/24 常见于家庭网络，通常有 254 个可用主机地址。", "Subnet / CIDR", "/31 与 /32 有专门含义；不要只看 IP 最后一段判断广播地址。"], "dhcp": ["自动分配地址", "路由器自动给设备分配 IP、网关和 DNS，像前台分配房间号。", "DHCP", "地址冲突或租约过期会影响连接；手动填 IP 要与网络规划一致。"], "dns": ["域名解析", "把网站名字换成网络地址，像查通讯录找电话号码。", "DNS", "解析成功不代表网页能打开；解析失败也不一定是 Wi-Fi 信号弱。"], "nat": ["地址转换", "让局域网里的多个设备共用一个公网出口地址。", "NAT", "手机内网 IP 与公网查询结果不同通常是正常现象。"], "ssh": ["加密远程终端", "SSH 用加密连接管理路由器、交换机或服务器。Telnet 是明文终端，两者不是同一协议。", "SSH / Telnet", "设备需要先开启相应服务；连接超时先核对地址、端口与设备设置。"], "fingerprint": ["服务器主机指纹", "SHA256 指纹是服务器公钥的摘要，类似设备身份证的校验码，不是密码。", "SSH Host Key / SHA256", "首次读取后与管理员提供的指纹核对，再确认连接；已知设备指纹变化要重新核实。"], "trace": ["路由追踪", "逐跳查看数据途经哪些路由器；TTL 限制一个探测包最多走几跳。", "Traceroute / TTL", "星号表示该跳未回复，不直接等于该节点断网。"], "poe": ["网线供电", "同一根网线同时传数据和供电。PSE 是供电的交换机，PD 是摄像头或 AP 等受电设备。", "PoE / PSE / PD", "设备功耗加线损与余量后，仍要小于交换机总预算，也要符合单口上限。"], "mcs": ["调制编码索引", "无线设备选择的一组编码与调制档位。档位高通常更快，但需要更好的信号质量。", "MCS / QAM", "支持的最高 MCS 是能力；当前正在用的 MCS 才是实时状态，两者不要混为一谈。"], "nss": ["空间流", "利用多个天线通道同时传不同的数据，像多条并行传送带。", "NSS / MIMO", "4×4 AP 配 2×2 手机，手机单链路通常用不到 4 条空间流。"], "ofdma": ["多用户频率分配", "把信道分成多个资源单元分给不同设备，让小数据传输更有秩序。", "OFDMA / RU / MRU", "热点支持 OFDMA，不代表每个数据包都正在使用；RU 是资源单元，MRU 是多个资源单元。"], "gi": ["保护间隔", "无线符号之间留出的一点间隔，用来减轻反射信号的影响。", "GI", "更短的 GI 可提高理论速率，但环境与协议支持也要匹配。"], "mlo": ["多链路通信", "Wi-Fi 7 可把同一设备的多个无线链路组织起来；MLD 是整个多链路设备的标识。", "MLO / MLD / EMLSR", "有多个附属链路不等于全部同时传输；EMLSR 可在多链路间切换单个射频。"], "roam": ["漫游切换", "手机移动时从一个 AP 转到另一个 AP，网络名称可以不变，BSSID 通常会变。", "Roaming / 802.11k/v/r", "k 帮助了解邻居，v 可建议切换，r 缩短认证流程；是否切换仍与手机策略有关。"], "arp": ["局域网寻址", "在 IPv4 局域网中询问某个 IP 对应哪个 MAC 地址。", "ARP", "普通连接与 Ping 测试没有发现异常，不等于排除了 ARP 欺骗。"], "db": ["dB 与 dBm", "dBm 表示功率大小，dB 表示两个功率之间的差值。两处 RSSI 相减可用于粗略比较衰减。", "dB / dBm", "-50 到 -60 dBm 是弱了 10 dB，不是弱了 10%。手机测量会受握姿与环境影响。"], "fresnel": ["菲涅耳区", "无线网桥两端连线周围也需要留出空间，不能只看中间那条直线有没有挡住。", "Fresnel Zone", "树冠和建筑进入这片区域也会影响链路；高度计算需要结合现场地形。"], "rtsp": ["摄像头视频流", "RTSP 是控制视频流的一种协议；主码流通常用于录像，子码流常用于低带宽预览。", "RTSP / Main Stream / Sub Stream", "录像容量取决于实际码率与时间；分辨率高不必然等于码率固定。"], "acceptance": ["验收阈值", "测试前约定最低信号、最高延迟、允许丢包和最低内网速率，再按实测值逐项判断。", "Acceptance / Threshold", "未配置或未完成的项目应保持待测，不能当成通过。"]});
function val(v,suffix=''){return v===null||v===undefined||v===''||v===-1?'—':esc(v)+suffix;}
function tooltip(key){return `<button class="help" data-help="${key}" aria-label="解释${glossary[key][0]}">?</button>`;}
function onlineNetworks(){return (data.networks||[]).filter(n=>Number.isFinite(n.ageMs)&&n.ageMs<120000);}
function getConnectedScan(){return onlineNetworks().find(n=>n.bssid===data.connection?.bssid);}
function renderBanner(){
 $('#mode-badge').textContent=native?'本机实时数据':'未连接手机数据';
 let html='';
 if(!native)html='<div class="notice">请在 Android 应用中读取真实 Wi-Fi 数据。这里不显示模拟网络。</div>'; else if(data.scanState==='loading')html='<div class="notice">正在读取设备的 Wi-Fi 状态…</div>';
 else if(!data.permission)html='<div class="notice"><span data-icon="location"></span><span><b>开启扫描，看看附近的 Wi-Fi</b><br>Android 扫描需要精确位置权限。应用不读取 GPS，也不上传网络信息。</span><button data-action="permission">开启权限</button></div>';
 else if(!data.wifiEnabled)html='<div class="notice"><span data-icon="wifi"></span><span>Wi-Fi 已关闭。打开后再扫描附近网络。</span><button data-action="wifi-settings">打开 Wi-Fi</button></div>';
 else if(!data.locationEnabled)html='<div class="notice"><span data-icon="location"></span><span>系统位置服务未开启，附近网络扫描需要它配合。</span><button data-action="location-settings">前往开启</button></div>';
 else if(['throttled','failed','timeout'].includes(data.scanState))html='<div class="notice"><span data-icon="info"></span><span>'+esc(data.message||'本次扫描未更新，暂时展示已有记录。稍后再刷新。')+'</span></div>';
 $('#status-banner').innerHTML=html;
 $('#scan-label').textContent=data.scanState==='scanning'&&!demo?'正在扫描…':'刷新扫描';
 $('#scan-button').disabled=data.scanState==='scanning'&&!demo;
 $('#update-time').textContent=demo?'示例数据 · 仅用于界面体验':data.sampleTime?'连接状态更新于 '+new Date(data.sampleTime).toLocaleTimeString('zh-CN',{hour12:false}):'等待读取网络';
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
function toolContext(){if(page==='professional')return Pro.current();if(page==='learn'||(page==='roaming'&&compactNavigation.matches))return {id:page,title:titles[page][0]};return null;}
function toolBack(){if(page==='professional'){if(Pro.back()){window.scrollTo(0,0);return;}}else{Field.leave();page='professional';}render();window.scrollTo(0,0);}
function render(preserve=false){
 const channelOpen=preserve&&!!document.querySelector('.channel-selector')?.open,active=document.activeElement;
 const fieldAttr=active?.matches('input,select,textarea')?active.getAttributeNames().find(k=>k.startsWith('data-')):null;
 const focusSelector=fieldAttr?'['+fieldAttr+'='+JSON.stringify(active.getAttribute(fieldAttr))+']':active?.matches('input,select,textarea')&&active.id?'#'+active.id:null;
 const caret=focusSelector?{start:active.selectionStart,end:active.selectionEnd}:null;
 const panelStates=preserve?Array.from(document.querySelectorAll('#content details')).map(x=>x.open):[],password=preserve?document.querySelector('#pro-password')?.value:null;
 const scrollY=window.scrollY, chartOffsets=preserve?Array.from(document.querySelectorAll('.chart-frame')).map(e=>e.scrollLeft):[];
 const t=titles[page],context=toolContext();$('#crumb').textContent=context?context.title:t[0];$('#page-title').textContent=t[0];$('#page-subtitle').textContent=t[1];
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
const tiers=['很弱','偏弱','一般','良好','很强'];
function minus(v){return String(v).replace(/^-/,'−');}
function chevron(){return `<span class="chevron">${icon('chevron')}</span>`;}
function signalScale(rssi,q,valid){
 const active=valid?tiers.indexOf(q.label):-1,pos=valid?(Math.max(-90,Math.min(-30,rssi))+90)/60*100:null;
 const ticks=[[-90,0],[-80,16.67],[-70,33.33],[-60,50],[-50,66.67],[-30,100]];
 return `<div class="signal-scale" role="img" aria-label="${valid?`信号刻度：${minus(rssi)} dBm，处于“${q.label}”档（共五档：很弱、偏弱、一般、良好、很强）`:'信号刻度：连接后显示所在档位'}"><div class="scale-labels" aria-hidden="true">${tiers.map((t,i)=>`<span class="${i===active?'active':''}">${t}</span>`).join('')}</div><div class="scale-bar" aria-hidden="true"><div class="scale-track">${tiers.map((t,i)=>`<span class="${i===active?'active':''}"></span>`).join('')}</div>${pos===null?'':`<i class="scale-marker" style="left:${pos.toFixed(1)}%"></i>`}</div><div class="scale-ticks" aria-hidden="true">${ticks.map(([v,p],i)=>`<span${i&&i<ticks.length-1?` style="left:${p}%"`:''}>${minus(v)}</span>`).join('')}</div></div>`;
}
function sparkline(){
 const last=history.length?history[history.length-1].t:0,win=history.filter(p=>p.t>=last-60000);
 if(win.length<2)return '<div class="hero-trend"><span class="hero-trend-empty">保持连接，正在记录最近 60 秒的信号变化…</span></div>';
 const rs=win.map(p=>p.r),lo=Math.min(...rs),hi=Math.max(...rs),span=Math.max(1,last-win[0].t),secs=Math.max(1,Math.round(span/1000));
 const W=236,H=36,mid=(lo+hi)/2,range=Math.max(8,hi-lo);
 const pts=win.map(p=>[(4+(p.t-win[0].t)/span*(W-10)).toFixed(1),(H/2-(p.r-mid)/range*(H-10)).toFixed(1)]),end=pts[pts.length-1];
 return `<div class="hero-trend"><div class="hero-trend-text"><small>最近 ${secs} 秒</small><b>波动 ${hi-lo} dB</b></div><svg class="sparkline" viewBox="0 0 ${W} ${H}" role="img" aria-label="最近 ${secs} 秒信号强度曲线，在 ${minus(lo)} 到 ${minus(hi)} dBm 之间"><path d="M${pts.map(p=>p.join(',')).join(' L')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${end[0]}" cy="${end[1]}" r="4" fill="currentColor" stroke="var(--hero-bg)" stroke-width="2"/></svg></div>`;
}
function overview(){
 const n=data.connection||{},scan=getConnectedScan(),connected=!!n.connected,valid=connected&&C.validRssi(n.rssi),q=C.quality(valid?n.rssi:NaN);
 const ch=C.channel(n.frequency),b=C.band(n.frequency),width=scan?.width;
 const sec=scan?C.security(scan.capabilities):'待扫描确认';
 const online=onlineNetworks(),count=online.length;
 const name=n.ssid||'网络名称待授权',meta=[b?b+' GHz':'频段待获取',C.standard(n.standard),sec].join(' · ');
 const head=connected?`<button class="hero-ssid" data-action="connection" aria-label="查看 ${esc(name)} 的 Wi-Fi 信息"><span class="hero-title"><span>${esc(name)}</span>${icon('chevron')}</span><span class="hero-meta">${esc(meta)}</span></button>`:'<div class="hero-ssid"><span class="hero-title"><span>连接你的 Wi-Fi</span></span><span class="hero-meta">打开系统 Wi-Fi 设置，选择一个网络</span></div>';
 const verdict=valid?['信号'+q.label,q.hint]:connected?['信号待获取','正在读取信号强度']:['等待连接','连接 Wi-Fi 后查看信号'];
 const cell=(cls,key,label,value,unit,note)=>`<button class="${cls}" data-help="${key}" aria-label="${label}：${value==='—'?'待获取':value+(unit?' '+unit:'')}，查看说明"><span class="param-label">${label}</span><span class="param-value">${value==='—'?'<span class="value-empty">–</span>':value}${unit?`<small>${unit}</small>`:''}</span><span class="param-note">${note}</span></button>`;
 const top=online.slice().sort((a,b)=>b.rssi-a.rssi).slice(0,3);
 return `<div class="overview">
 <section class="hero tone-${connected?q.tone:'muted'}" aria-label="当前连接"><div class="hero-head">${head}<span class="connection-state ${connected?(n.validated?'is-good':'is-pending'):'is-idle'}"><i class="dot"></i>${connected?(n.validated?'已连接 · 可上网':'已连接 · 待确认'):'待连接'}</span></div><div class="hero-reading">${valid?`<span class="hero-rssi">${minus(n.rssi)}</span>`:'<span class="hero-rssi is-empty" aria-label="暂无读数">–</span>'}<span class="hero-unit">dBm</span><div class="hero-verdict"><strong>${verdict[0]}</strong><span>${verdict[1].split('，').join('，<br>')}</span></div></div>${signalScale(n.rssi,q,valid)}${connected?sparkline():`<button class="primary hero-action" data-action="wifi-settings">${icon('wifi')}打开 Wi-Fi 设置</button>`}</section>
 <section class="params-card" aria-label="关键参数">${cell('param-item param-primary','speed','连接速率',val(n.linkSpeed),'Mbps','协商值，非网速')}${cell('param-item param-primary','channel','当前信道',val(ch),'',b?b+' GHz 频段':'连接后显示')}${cell('param-item','width','信道宽度',width===8080?'80+80':val(width),'MHz',width?'占用频率范围':'等待扫描')}</section>
 ${overviewSuggestion(n,b,count)}
 <section class="nearby-card" aria-label="附近的 Wi-Fi"><div class="nearby-head"><h2>附近的 Wi-Fi <span>· ${count} 个</span></h2><button class="see-all" data-page="networks">查看全部</button></div>${miniRows(top)}</section>
 </div>`;
}
function overviewSuggestion(n,b,count){
 const s=n.connected&&b?channelSummary(C.recommendations(onlineNetworks(),b,n.bssid,n.frequency),b,n.frequency):null;
 const text=s&&s.keep?[`当前信道 ${s.current.channel} 的估算重叠最低`,'建议保持']:s&&s.current?[`信道 ${s.current.channel} 上有 ${s.current.neighborCount} 个重叠热点`,`换到信道 ${s.best.channel}，估算重叠低 ${s.pct}%`]:['看看周围的无线环境',count?`附近有 ${count} 个热点，查看信道分布`:'刷新扫描后查看信道分布'];
 return `<button class="suggest-row" data-page="channels"${b&&n.connected?` data-channel-band="${b}"`:''}><span class="suggest-icon">${icon('chart')}</span><span class="suggest-text"><strong>${text[0]}</strong><small>${text[1]}</small></span>${chevron()}</button>`;
}
function miniRows(list){
 if(!list.length)return `<div class="nearby-empty"><span>${data.permission===false?'开启扫描权限后，这里显示附近网络':'还没有近期的扫描结果'}</span>${native&&data.permission===false?'<button class="secondary" data-action="permission">开启权限</button>':''}</div>`;
 return list.map(n=>{const q=C.quality(n.rssi),lit=Math.max(1,tiers.indexOf(q.label)),ssid=n.ssid||'隐藏名称的网络',current=n.bssid===data.connection?.bssid;
  return `<button class="mini-network" data-network="${esc(n.bssid)}" aria-label="查看 ${esc(ssid)} · ${esc(n.bssid)} 的 INFO、OPER、MLO">${signalBars(n.rssi)}<span class="mini-main"><span class="mini-name"><span>${esc(ssid)}</span>${current?'<span class="tag-current">当前</span>':''}</span><span class="mini-meta">信道 ${val(C.channel(n.frequency))} · ${val(C.band(n.frequency))} GHz · ${esc(C.security(n.capabilities))}</span></span><span class="mini-rssi"><b>${C.validRssi(n.rssi)?minus(n.rssi):'—'}</b><small>dBm</small></span></button>`;}).join('');
}
function signalBars(rssi){const q=C.quality(rssi),lit=Math.max(1,tiers.indexOf(q.label));return `<span class="mini-bars" role="img" aria-label="信号${q.label}">${[0,1,2,3].map(i=>`<i class="${i<lit?'on':''}"></i>`).join('')}</span>`;}
function networkRows(list){
 if(!list.length)return `<div class="list-empty"><span data-icon="radar"></span><h3>${data.permission===false?'等你开启扫描权限':'暂时没有符合条件的网络'}</h3><p>${data.permission===false?'开启后即可扫描附近网络。':'刷新扫描，或试试其他频段和关键词。'}</p>${!demo&&data.permission===false?'<button class="primary" data-action="permission">开启权限</button>':''}</div>`;
 // BSSID only where it is needed to tell rows apart: repeated or hidden SSIDs.
 const names={};list.forEach(n=>{const k=n.ssid||'';names[k]=(names[k]||0)+1;});
 return '<div class="network-row labels"><span>网络名称</span><span>信号强度</span><span>信道</span><span class="band-col">频段</span><span class="security-col">加密方式</span><span></span></div>'+list.map(n=>{const ssid=n.ssid||'隐藏名称的网络',current=n.bssid===data.connection?.bssid,stale=!(n.ageMs<120000),sec=C.security(n.capabilities),showBssid=!n.ssid||names[n.ssid||'']>1;
  return `<button class="network-row" data-network="${esc(n.bssid)}" aria-label="查看 ${esc(ssid)} · ${esc(n.bssid)} 的 INFO、OPER、MLO"><span class="name">${signalBars(n.rssi)}<span class="net-main"><span class="mini-name"><span>${esc(ssid)}</span>${current?'<span class="tag-current">当前</span>':''}</span><span class="mini-meta">信道 ${val(C.channel(n.frequency))} · ${val(C.band(n.frequency))} GHz · ${esc(sec)}${stale?' · <span class="stale">较早记录</span>':''}</span>${showBssid?`<span class="network-bssid">${esc(n.bssid)}</span>`:''}</span></span><span class="signal-value"><b>${C.validRssi(n.rssi)?minus(n.rssi):'—'}</b><small>dBm</small></span><span class="ch-col">${val(C.channel(n.frequency))}</span><span class="band-col">${val(C.band(n.frequency))} GHz</span><span class="security-col">${esc(sec)}</span><span class="row-chevron">${icon('chevron')}</span></button>`;}).join('');
}
let hiddenChannels=new Set(),channelGroup='all';
// 5 GHz 低 / 中段为信道 36–144，高频段为信道 149 起。
function inChannelGroup(n){return band!=='5'||channelGroup==='all'||(channelGroup==='low'?n.frequency<5730:n.frequency>=5730);}
function channelChart(list,recommended=[]){
 const conn=data.connection||{},group=band==='5'?channelGroup:'all';
 const limits=band==='2.4'?[2397,2497]:band==='6'?[5925,7125]:group==='low'?[5150,5730]:group==='high'?[5730,5900]:[5150,5900];
 // 2.4 GHz、全 5 GHz 与 5 GHz 高频段按卡片宽度绘制（1 单位 = 1 像素）；低 / 中段与 6 GHz 保持横向滚动。
 const avail=Math.max(300,Math.min(960,Math.round((document.querySelector('#content')?.clientWidth||358)-24)));
 const W=band==='6'?1900:group==='low'?Math.max(avail,720):avail,fit=W===avail,H=176,left=30,right=8,top=16,bottom=150;
 const x=f=>left+(f-limits[0])/(limits[1]-limits[0])*(W-left-right),y=r=>bottom-(Math.max(-87,Math.min(-30,r))+90)/60*(bottom-top);
 const textWidth=s=>Array.from(String(s)).reduce((w,c)=>w+(c.charCodeAt(0)>255?12:6.6),4);
 const boxes=[],free=b=>b.x0>=0&&b.x1<=W&&!boxes.some(o=>b.x0<o.x1+4&&b.x1>o.x0-4&&b.y0<o.y1+2&&b.y1>o.y0-2);
 let svg='<defs><clipPath id="plot"><rect x="'+left+'" y="'+top+'" width="'+(W-left-right)+'" height="'+(bottom-top)+'"/></clipPath></defs>';
 for(const r of [-40,-60,-80])svg+=`<line x1="${left}" x2="${W-right}" y1="${y(r).toFixed(1)}" y2="${y(r).toFixed(1)}" stroke="var(--line)"/><text x="0" y="${(y(r)+4).toFixed(1)}" fill="var(--muted)" font-size="12">${minus(r)}</text>`;
 const pick=recommended[0],current=band===C.band(conn.frequency)?C.channel(conn.frequency):null;
 if(pick){const center=x(C.freq(pick.channel,band)),half=Math.max(4,10/(limits[1]-limits[0])*(W-left-right)),rx=Math.max(left,center-half),rw=Math.max(0,Math.min(W-right,center+half)-rx);
  if(rw>0){const label='首选 '+pick.channel,lw=textWidth(label),lx=Math.max(left+lw/2,Math.min(W-right-lw/2,rx+rw/2));boxes.push({x0:lx-lw/2,x1:lx+lw/2,y0:0,y1:top});
   svg+=`<rect x="${rx.toFixed(1)}" y="${top}" width="${rw.toFixed(1)}" height="${bottom-top}" rx="3" fill="var(--accent)" fill-opacity=".22"/><text class="cjk" x="${lx.toFixed(1)}" y="11" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">${label}</text>`;}}
 const tickSets={'2.4':[1,2,3,4,5,6,7,8,9,10,11,12,13,14],'6':[1,17,33,49,65,81,97,113,129,145,161,177,193,209,225],all:[36,52,100,116,132,149,165],low:[36,44,52,60,100,108,116,124,132,140],high:[149,153,157,161,165,169,173,177]};
 const strong=[pick?.channel,current].filter(c=>Number.isFinite(c)),ticks=band==='5'?tickSets[group]:tickSets[band];
 const placed=strong.slice();ticks.forEach(ch=>{const px=x(C.freq(ch,band));if(px>=left-6&&px<=W-right+6&&!placed.some(o=>Math.abs(x(C.freq(o,band))-px)<(fit&&band!=='2.4'?26:14)))placed.push(ch);});
 placed.forEach(ch=>{const px=x(C.freq(ch,band));if(px<left-6||px>W-right+6)return;const b=strong.includes(ch);svg+=`<text x="${px.toFixed(1)}" y="167" text-anchor="middle" fill="${b?'var(--ink)':'var(--muted)'}" font-size="${b?13:12}" font-weight="${b?600:500}">${ch}</text>`;});
 svg+=`<line x1="${left}" x2="${W-right}" y1="${bottom}" y2="${bottom}" stroke="var(--faint)"/>`;
 const curves=[],labels=[];
 list.slice().sort((a,b)=>Number(a.bssid===conn.bssid)-Number(b.bssid===conn.bssid)||a.rssi-b.rssi).forEach(n=>{const mine=n.bssid===conn.bssid,color=mine?'var(--chart-current)':'var(--chart-neighbor)';
  C.spans(n).forEach(([lo,hi],k)=>{const a=x(lo),b=x(hi),mid=(a+b)/2,peak=y(n.rssi),span=b-a;
   curves.push(`<g clip-path="url(#plot)" class="network-curve" data-network="${esc(n.bssid)}" role="button" tabindex="0" aria-label="查看 ${esc(n.ssid||'隐藏网络')} · ${esc(n.bssid)} 的详情"><path d="M${a.toFixed(1)},${bottom} C${(a+span*.2).toFixed(1)},${bottom} ${(a+span*.19).toFixed(1)},${peak.toFixed(1)} ${mid.toFixed(1)},${peak.toFixed(1)} C${(b-span*.19).toFixed(1)},${peak.toFixed(1)} ${(b-span*.2).toFixed(1)},${bottom} ${b.toFixed(1)},${bottom}Z" fill="${color}" fill-opacity="${mine?'.16':'.12'}" stroke="${color}" stroke-width="2"/></g>`);
   if(k===0)labels.push({n,mine,a,b,mid,peak});if(mine)boxes.push({x0:a,x1:b,y0:peak,y1:bottom});});});
 svg+=curves.join('');
 // 直接标注：当前连接一定标注；全频段视图最多再标注一个邻居，其余视图标注不重叠的邻居。
 labels.sort((p,q)=>Number(q.mine)-Number(p.mine)||q.n.rssi-p.n.rssi);let neighbours=0;
 labels.forEach(l=>{const name=(l.n.ssid||'隐藏网络').slice(0,16);
  if(l.mine){const detail=`${minus(l.n.rssi)} dBm${l.n.width?' · '+(l.n.width===8080?'80+80':l.n.width)+' MHz':''}`,w=Math.max(textWidth(name)+8,textWidth(detail)),ty=Math.max(top+12,l.peak-2);
   let tx=l.b+6,anchor='start';if(tx+w>W-right){tx=l.a-6;anchor='end';}if(anchor==='end'&&tx-w<left){tx=Math.max(left+w/2,Math.min(W-right-w/2,l.mid));anchor='middle';}
   const x0=anchor==='start'?tx:anchor==='end'?tx-w:tx-w/2;boxes.push({x0,x1:x0+w,y0:ty-12,y1:ty+17});
   svg+=`<text class="cjk" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="var(--ink)">${esc(name)}</text><text x="${tx.toFixed(1)}" y="${(ty+15).toFixed(1)}" text-anchor="${anchor}" font-size="13" fill="var(--muted)">${detail}</text>`;return;}
  if(fit&&neighbours>=1)return;const w=textWidth(name),ty=Math.max(top+10,l.peak-6),box={x0:l.mid-w/2,x1:l.mid+w/2,y0:ty-11,y1:ty+3};
  if(!free(box))return;boxes.push(box);neighbours++;svg+=`<text class="cjk" x="${l.mid.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(name)}</text>`;});
 if(!list.length)svg+=`<text class="cjk" x="${W/2}" y="86" text-anchor="middle" fill="var(--muted)" font-size="14">该频段暂无近期扫描记录</text>`;
 const mine=list.find(n=>n.bssid===conn.bssid);
 return `<svg class="channel-svg${fit?' fit':''}" viewBox="0 0 ${W} ${H}"${fit?'':` style="min-width:${W}px;width:${W}px"`} role="group" aria-label="${band} GHz 信道信号分布图，横轴为信道，纵轴为信号强度（dBm）。${mine?esc(mine.ssid||'当前网络')+' 在信道 '+C.channel(mine.frequency)+'，信号 '+minus(mine.rssi)+' dBm。':''}${pick?'橙色区域是首选信道 '+pick.channel+'。':''}曲线表示近似频谱范围而非频谱仪测量。">${svg}</svg>`;
}
function channelRecommendationCards(rank){
 if(!rank.length)return `<section class="empty-recommendations" aria-label="信道推荐"><div><h2>等待 ${band} GHz 扫描数据</h2><p>获得近期有效的热点记录后，这里会显示推荐信道。</p></div><button class="secondary" data-action="scan">刷新扫描</button></section>`;
 const s=channelSummary(rank,band,data.connection?.frequency),best=s.best,current=s.current,picks=rank.slice(0,2);
 const verdict=s.keep?['建议保持',`当前信道 ${best.channel} 的估算重叠最低`]:current?[`建议换到 ${best.channel}`,`估算重叠较当前 ${current.channel} 低 ${s.pct}%`]:[`信道 ${best.channel} 的估算重叠最低`,'本次扫描 · 未连接此频段'];
 const cols=(current&&!picks.includes(current)?[{n:current,label:'当前',pick:false}]:[]).concat(picks.map((n,i)=>({n,label:i?'备选方案':'首选推荐',pick:i===0})));
 const row=(label,format,numeric)=>`<tr><th scope="row">${label}</th>${cols.map(c=>`<td class="${[numeric?'num-cell':'',c.pick?'is-pick':''].join(' ').trim()}">${format(c.n)}</td>`).join('')}</tr>`;
 return `<section class="reco-hero${s.keep?' is-keep':''}" aria-label="信道推荐"><div class="reco-top"><span>推荐信道</span><span class="reco-chip">${band} GHz · 20 MHz</span></div><div class="reco-main"><span class="reco-number">${best.channel}</span><div class="reco-verdict"><strong>${verdict[0]}</strong><span>${verdict[1]}</span></div></div></section>
  <section class="comparison-card"><table class="channel-comparison" aria-label="推荐信道与扫描依据"><thead><tr><td>扫描指标</td>${cols.map(c=>`<th scope="col" class="${c.pick?'is-pick':''}"><span>${c.label}</span><strong>${c.n.channel}</strong></th>`).join('')}</tr></thead>
  <tbody>${row('重叠热点',n=>n.neighborCount+' 个')}${row('较强热点',n=>n.strongCount+' 个')}${row('最强邻居',n=>n.strongestRssi===null?'未观察到':String(n.strongestRssi).replace(/^-/,'−')+' dBm',true)}${row('重叠指数',n=>n.score===0?'0':n.score<0.01?'&lt;0.01':n.score.toFixed(2),true)}</tbody></table>
  <p class="recommend-note"><span data-icon="info"></span><span>指数越低，估算重叠越少。较强热点指信号 ≥ −67 dBm。${band==='2.4'?'候选信道为 1、6、11。':'仅比较近期扫描到的主信道。'}实际可用信道以路由器设置为准。</span></p></section>`;
}
// 首页建议与信道页共用同一套计算，保证两处结论一致。
function channelSummary(rank,b,frequency){
 if(!rank.length)return null;
 const best=rank[0],current=C.band(frequency)===b?rank.find(n=>n.channel===C.channel(frequency))||null:null;
 return {best,current,keep:current===best,pct:current&&current!==best?Math.round((1-best.score/current.score)*100):null};
}
function channels(){
 const conn=data.connection||{},all=onlineNetworks().filter(n=>C.band(n.frequency)===band&&inChannelGroup(n)),list=all.filter(n=>!hiddenChannels.has(n.bssid)),rank=C.recommendations(onlineNetworks(),band,conn.bssid,conn.frequency),max=Math.max(0.000001,...rank.map(n=>n.score));
 const neighbours=list.filter(n=>n.bssid!==conn.bssid).length,hint=band==='6'||(band==='5'&&channelGroup==='low')?'左右滑动查看完整图表':band==='5'&&channelGroup==='all'?'选择分段可放大':'';
 return `<div class="segmented band-switch" role="group" aria-label="分析频段">${['2.4','5','6'].map(b=>`<button data-band="${b}" class="${b===band?'active':''}" aria-pressed="${b===band}">${b} GHz</button>`).join('')}</div>${channelRecommendationCards(rank)}<section class="card channel-chart-card"><div class="chart-head"><div><h2>信道里的邻居</h2><small>${list.length} 个近期热点 · 仅本机可见范围</small></div><button class="text-link" data-help="channel">怎么看这张图？</button></div>${band==='5'?`<div class="segmented zoom-switch" role="group" aria-label="5 GHz 显示范围">${[['all','全 5 GHz'],['low','低 / 中段'],['high','高频段']].map(([k,t])=>`<button data-channel-group="${k}" class="${channelGroup===k?'active':''}" aria-pressed="${channelGroup===k}">${t}</button>`).join('')}</div>`:''}<details class="channel-selector"><summary>显示信号 · ${list.length} / ${all.length}</summary><div class="pro-actions"><button class="secondary" data-channel-all="show">全选</button><button class="secondary" data-channel-all="hide">全部隐藏</button></div>${all.map(n=>`<label><input type="checkbox" data-channel-visible="${esc(n.bssid)}" ${hiddenChannels.has(n.bssid)?'':'checked'}> ${esc(n.ssid||'隐藏网络')} · ${esc(n.bssid)}</label>`).join('')}</details><div class="chart-frame">${channelChart(list,rank.slice(0,2))}</div><div class="chart-key"><span><i class="key-current"></i>当前连接</span><span><i class="key-neighbor"></i>附近热点 · ${neighbours} 个</span>${rank.length?'<span><i class="key-reco"></i>推荐信道</span>':''}${hint?`<span class="key-hint">${hint}</span>`:''}</div><div class="chart-caption"><span data-icon="info"></span>曲线越高信号越强，宽度表示占用范围。点击曲线或下方名称查看详情。</div><div class="channel-legend">${list.map(n=>`<button class="legend-network" data-network="${esc(n.bssid)}" aria-label="查看 ${esc(n.ssid||'隐藏网络')} · ${esc(n.bssid)} 的详情"><i class="legend-dot${n.bssid===conn.bssid?' is-current':''}"></i><span>${esc(n.ssid||'隐藏网络')}<small>${esc(n.bssid)}${n.bssid===conn.bssid?' · 当前连接':''}</small></span><span>›</span></button>`).join('')}</div></section><div class="channel-bottom"><section class="card"><div class="card-title"><h2>相对重叠对比</h2><span class="small-label">条形越短，估算重叠越少</span></div>${rank.length?rank.slice(0,6).map((n,i)=>`<div class="rank-row${i===0?' is-best':''}"><span class="rank-number">0${i+1}</span><span>信道 ${n.channel}</span><div class="rank-track"><span style="width:${n.score/max*100}%"></span></div><small>${n.score===0?'未观察到重叠':(n.score<0.01?'<0.01':n.score.toFixed(2))+' 相对值'}</small></div>`).join(''):'<div class="empty">扫描数据更新后显示对比</div>'}</section><section class="card"><div class="card-title"><h2>选信道，不用靠猜</h2><span data-icon="book"></span></div><ol class="explain-list"><li>先观察曲线有没有相互重叠。</li><li>注意较强的邻居信号，弱信号的影响通常更小。</li><li>2.4 GHz 可先对比 1、6、11；不是所有地区都支持所有信道。</li><li>修改路由器信道后，再到常用位置观察。</li></ol><div class="chart-caption">本应用只分析网络，不自动更改路由器设置。</div></section></div>`;
}
function bandCount(b){return (data.networks||[]).filter(n=>b==='all'||C.band(n.frequency)===b).length;}
function filterLabel(b){return `${b==='all'?'全部':b+' GHz'} <span class="seg-count">${bandCount(b)}</span>`;}
function networks(){
 return `<div class="segmented band-switch net-filter" role="group" aria-label="附近网络频段">${['all','2.4','5','6'].map(b=>`<button data-filter="${b}" class="${b===networkBand?'active':''}" aria-pressed="${b===networkBand}">${filterLabel(b)}</button>`).join('')}</div><div class="search-row"><label class="search-field">${icon('search')}<input id="search" class="search" type="search" aria-label="搜索网络名称或热点标识" placeholder="搜索名称或 BSSID" value="${esc(search)}" autocomplete="off"></label><select id="sort" class="sort" aria-label="网络排序"><option value="signal" ${sort==='signal'?'selected':''}>信号强弱</option><option value="name" ${sort==='name'?'selected':''}>名称</option><option value="channel" ${sort==='channel'?'selected':''}>信道</option></select></div><div id="network-list">${filteredNetworks()}</div><div class="chart-caption"><span data-icon="info"></span>一个路由器可能广播多个热点。每个 SSID 都可点击查看 INFO / OPER / MLO，无需连接。同名网络通过 BSSID 区分。超过 2 分钟的缓存会标注为较早记录。</div>`;
}
function filteredNetworks(){
 const all=data.networks||[],list=all.filter(n=>(networkBand==='all'||C.band(n.frequency)===networkBand)&&((n.ssid||'')+' '+n.bssid).toLowerCase().includes(search.toLowerCase())).sort((a,b)=>sort==='name'?(a.ssid||'').localeCompare(b.ssid||'','zh'):sort==='channel'?(C.channel(a.frequency)||0)-(C.channel(b.frequency)||0):b.rssi-a.rssi);
 const ages=all.map(n=>n.ageMs).filter(Number.isFinite),scanned=data.sampleTime&&ages.length?new Date(data.sampleTime-Math.min(...ages)).toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit'}):'';
 const meta=`显示 ${list.length} 个${list.length!==all.length?' / 共 '+all.length+' 个':''}${scanned?' · 扫描于 '+scanned:''}`;
 return `<p class="list-meta" aria-live="polite">${meta}</p><section class="list-card" aria-label="附近的无线网络">${networkRows(list)}</section>`;
}
function learn(){return `<div class="learn-grid">${Object.entries(glossary).map(([key,g],i)=>`<article class="card learn-card"><span class="eyebrow">0${i+1} / ${esc(g[2])}</span><h2>${g[0]}</h2><p>${g[1]}</p><small>${g[3]}</small></article>`).join('')}</div>`;}
function showSheet(html){detailContext=null;$('#sheet').classList.remove('wifi-detail-sheet');$('#sheet-body').innerHTML=html;hydrate();if(!$('#sheet').open)$('#sheet').showModal();}
function details(n,current=false,keepTab=false){
 detailContext={bssid:S.key(n.bssid),seed:n};if(!keepTab)detailTab='info';renderDetails(true);
}
function selectedDetail(){return S.resolve(data,detailContext.bssid,detailContext.seed);}
function detailChoices(){return S.choices(data,detailContext?.seed);}
function changeDetail(bssid){const item=detailChoices().find(n=>S.key(n.bssid)===S.key(bssid));if(item)details(item,false,true);}
function updateDetailPicker(n,live){
 const list=detailChoices(),select=$('#detail-network'),id=S.key(n.bssid),index=list.findIndex(x=>S.key(x.bssid)===id);
 const options=list.map(x=>`<option value="${esc(S.key(x.bssid))}">${esc(x.ssid||'隐藏名称的网络')} · ${C.band(x.frequency)||'?'} GHz · ${esc(x.bssid)}</option>`).join('')||'<option value="">尚无可选热点</option>';
 // Avoid rebuilding a native dropdown on each 3-second signal refresh.
 if(select.dataset.options!==options){select.innerHTML=options;select.dataset.options=options;}
 select.value=id;select.disabled=!list.length;
 $('#detail-position').textContent=index<0?'尚未选中':`${index+1} / ${list.length}`;
 document.querySelectorAll('[data-detail-step]').forEach(b=>b.disabled=list.length<2);
 $('#sheet-body .detail-identity h2').textContent=n.ssid||'隐藏名称的网络';
 $('#sheet-body .detail-identity p').textContent=n.bssid||'热点标识待获取';
 $('#sheet-body .detail-identity .pill').textContent=demo?'示例数据':live?'当前连接':'扫描记录';
}
function detailCode(code){return WifiDetails.term(code);}
function advancedGroups(groups){
 const rows=items=>items.map(r=>`<div class="advanced-row ${r.estimate?'estimated-row':''}"><dt>${esc(r.label)}${detailCode(r.code)?`<small>${esc(detailCode(r.code))}</small>`:''}</dt><dd class="${/^(未获取|手机未返回|未连接该热点|等待|热点未|未收到)/.test(r.value)?'unavailable':''}">${esc(r.value)}${r.note?`<details class="field-explanation"><summary>说明</summary><span>${esc(r.note)}</span></details>`:''}</dd></div>`).join('');
 return groups.map(g=>{const deferred=g.rows.filter(r=>r.deferred);return `<section class="detail-group"><h3>${esc(g.name)}</h3><p>${esc(g.description)}</p><dl>${rows(g.rows.filter(r=>!r.deferred))}</dl>${deferred.length?`<details class="unreported-fields"><summary>逐包字段 · ${deferred.length} 项待提供</summary><p>手机未返回这些数据。上方黄色参考项仅为公式候选，展开可查看每项说明。</p><dl>${rows(deferred)}</dl></details>`:''}</section>`;}).join('');
}
function renderDetails(initial=false,resetPanel=false){
 if(!detailContext)return;
 const {n,live,recordMissing}=selectedDetail(),m=WifiDetails.model(n,live),body=$('#sheet-body'),sheet=$('#sheet'),scroll=sheet.scrollTop;
 if(initial){
 body.innerHTML=`<div class="detail-identity"><div><h2>${esc(n.ssid||'隐藏名称的网络')}</h2><p>${esc(n.bssid||'热点标识待获取')}</p></div><span class="pill">${demo?'示例数据':live?'当前连接':'扫描记录'}</span></div><div class="detail-picker"><div class="detail-picker-row"><button class="icon-button" data-detail-step="-1" aria-label="上一个热点">${icon('back')}</button><select id="detail-network" aria-label="选择网络（SSID）"></select><span id="detail-position" class="detail-count"></span><button class="icon-button" data-detail-step="1" aria-label="下一个热点">${icon('chevron')}</button></div><p>仅切换查看，不会连接网络；同名热点按 BSSID 区分。</p></div><div class="detail-tabs" role="tablist" aria-label="Wi-Fi 信息分类">${[['info','基本信息','INFO'],['oper','运行状态','OPER'],['mlo','多链路','MLO']].map(([id,label,en])=>`<button id="tab-${id}" role="tab" data-detail-tab="${id}" aria-controls="details-panel">${label}<small>${en}</small></button>`).join('')}</div><div id="details-panel" role="tabpanel"></div><div class="sheet-actions detail-actions"><button class="primary" data-action="share-details">导出这组信息</button><button class="secondary" data-action="wifi-settings">Wi-Fi 设置</button></div>`;
 sheet.classList.add('wifi-detail-sheet');if(!sheet.open)sheet.showModal();
 }
 document.querySelectorAll('[data-detail-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.detailTab===detailTab);b.setAttribute('aria-selected',b.dataset.detailTab===detailTab);b.tabIndex=b.dataset.detailTab===detailTab?0:-1;});
 const panel=$('#details-panel');panel.setAttribute('aria-labelledby','tab-'+detailTab);
 const openNotes=initial||resetPanel?[]:Array.from(panel.querySelectorAll('details')).map((d,i)=>d.open?i:-1).filter(i=>i>=0);
 updateDetailPicker(n,live);
 panel.innerHTML=`<div class="detail-source"><i class="dot"></i>${demo?'演示数据 · 用于体验分类与字段，不代表真实设备。':live?'系统连接值 · 热点广播值 · 公式推算参考，分别标注。':recordMissing?'保留的热点记录 · 本次扫描未返回；刷新扫描可更新。':'热点扫描信息 · '+(Number.isFinite(n.ageMs)?Math.round(n.ageMs/1000)+' 秒前':'记录时间未知')}</div>`+advancedGroups(m[detailTab])+(detailTab==='info'?`<p class="detail-footnote">${esc(m.note)}</p>`:'')+(detailTab==='mlo'?`<section class="detail-group"><h3>附属链路</h3><p>点击热点标识，查看对应链路的完整信息。</p>${m.links.length?m.links.map(l=>`<button class="mlo-link" data-linked-bssid="${esc(l.bssid||'')}" data-link-id="${l.id}"><span class="link-number">${l.id}</span><span class="link-description"><strong>链路 ${l.id} · ${esc(l.band?l.band+' GHz':'频段待获取')}</strong><span>${esc(l.bssid||'热点地址未提供')}</span><small>${esc(l.state||'连接状态未提供')}${l.channel?' · 信道 '+l.channel:''}${C.validRssi(l.rssi)?' · '+l.rssi+' dBm':''}</small>${l.rxSpeed||l.txSpeed?`<small>接收 ${l.rxSpeed||'—'} / 发送 ${l.txSpeed||'—'} Mbps</small>`:''}</span><span>›</span></button>`).join(''):'<div class="empty">暂未获取附属链路<br>扫描未返回链路信息时，不用“0”推断不支持。</div>'}</section>`:'');
 openNotes.forEach(i=>{const d=panel.querySelectorAll('details')[i];if(d)d.open=true;});
 sheet.scrollTop=initial||resetPanel?0:scroll;hydrate();
}
function settings(){const follow=WifiAppearance.mode()==='system',dark=WifiAppearance.dark();showSheet(`<h2>用你习惯的方式，看网络。</h2><div class="setting-row appearance-row"><div><h3>深色外观</h3><p id="appearance-hint">${follow?'随手机系统自动切换深浅色':'手动选择深色或浅色'}</p></div><div class="appearance-controls"><label><span>手动深色</span><button class="switch ${dark?'on':''}" role="switch" aria-checked="${dark}" aria-label="深色外观" data-action="theme" ${follow?'disabled':''}></button></label><label><span>跟随系统</span><button class="switch ${follow?'on':''}" role="switch" aria-checked="${follow}" aria-label="跟随系统" data-action="theme-system"></button></label></div></div><div class="setting-row"><div><h3>扫描与权限</h3><p>刷新只在前台触发；系统可能限制扫描频率。</p></div><button class="secondary" data-action="app-settings">系统设置</button></div><div class="setting-row" id="settings-author"><div><h3>作者信息</h3><p>酷安：存在元老</p></div></div><p>WiFi 明白 v1.1.5<br>中文界面 · 无需账号 · 不上传扫描信息<br>普通连接状态每 3 秒读取；漫游测试约 250 ms 采样，手动开始后只向指定目标发送 ICMP。离开应用停止测试。附近网络由你手动刷新。导出报告会包含网络名称、热点标识和本地地址，请自行选择接收方。</p>`);}
function syncAppearanceSettings(){const follow=WifiAppearance.mode()==='system',dark=WifiAppearance.dark();for(const [action,on] of [['theme',dark],['theme-system',follow]]){const b=document.querySelector('[data-action="'+action+'"]');if(b){b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));if(action==='theme')b.disabled=follow;}}const hint=document.querySelector('#appearance-hint');if(hint)hint.textContent=follow?'随手机系统自动切换深浅色':'手动选择深色或浅色';}
window.addEventListener('appearance-change',syncAppearanceSettings);
window.addEventListener('appearance-storage-error',()=>toast('外观已切换，但设置未保存，请检查本机存储空间。'));

function toast(s){$('#toast').textContent=s;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500);}
function makeReport(){const c=data.connection||{};return `WiFi 明白 · 网络报告\n数据来源：${demo?'示例数据（不是实测）':'本机 Wi-Fi'}\n生成时间：${new Date().toLocaleString('zh-CN')}\n当前网络：${c.ssid||'未连接'}\n信号：${C.validRssi(c.rssi)?c.rssi+' dBm':'待获取'}\n连接速率（非实际网速）：${c.linkSpeed>0?c.linkSpeed+' Mbps':'待获取'}\n本机地址：${c.ip||'待获取'}\n\n附近网络：\n`+(data.networks||[]).map(n=>`${n.ssid||'隐藏网络'} | ${n.bssid} | ${n.rssi} dBm | ${C.band(n.frequency)} GHz | 信道 ${C.channel(n.frequency)} | ${n.width===8080?'80+80':n.width||'?'} MHz | ${C.security(n.capabilities)} | ${Math.round(n.ageMs/1000)} 秒前`).join('\n');}
let pendingDetailReport='';
function exportReport(){exportText(makeReport());}
function exportText(report){if(native){Android.share(report);return;}const blob=new Blob([report],{type:'text/plain;charset=utf-8'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='WiFi明白-示例网络报告.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('示例网络报告已导出');}
function resetHistory(){history=[];lastSample=0;selectedId=null;}
document.addEventListener('click',e=>{
 if(e.target.closest('[data-pro-tool],[data-pro-recent]')&&!Pro.busy())Field.leave();
 if(ReportsDesk.click(e)||Suite.click(e)||Field.click(e)||Extra.click(e)||Pro.click(e))return;
 const cg=e.target.closest('[data-channel-group]');if(cg){channelGroup=cg.dataset.channelGroup;render(true);return;}
 const ca=e.target.closest('[data-channel-all]');if(ca){const ns=onlineNetworks().filter(n=>C.band(n.frequency)===band);if(ca.dataset.channelAll==='show')ns.forEach(n=>hiddenChannels.delete(n.bssid));else ns.forEach(n=>hiddenChannels.add(n.bssid));render(true);return;}
 const step=e.target.closest('[data-detail-step]');if(step&&detailContext){const list=detailChoices(),i=list.findIndex(n=>S.key(n.bssid)===detailContext.bssid);if(list.length){changeDetail(list[(i+Number(step.dataset.detailStep)+list.length)%list.length].bssid);$('[data-detail-step="'+step.dataset.detailStep+'"]').focus();}return;}
 const dt=e.target.closest('[data-detail-tab]');if(dt){detailTab=dt.dataset.detailTab;renderDetails(false,true);dt.focus();return;}
 const link=e.target.closest('[data-linked-bssid]');if(link){const bssid=link.dataset.linkedBssid;if(!bssid){toast('系统尚未提供这条链路的热点标识');return;}const item=(data.networks||[]).find(n=>n.bssid===bssid);if(item){details(item);return;}const {n}=selectedDetail(),l=WifiDetails.model(n,false).links.find(l=>l.bssid===bssid);details({ssid:'附属链路 '+link.dataset.linkId,bssid,frequency:l?.band&&l.channel?C.freq(l.channel,l.band):null,iesStatus:'missing'});toast('这条链路尚未出现在扫描结果中，详细字段等待下次扫描。');return;}
 const p=e.target.closest('[data-page]');if(p){Field.leave();e.preventDefault();page=p.dataset.page;if(p.dataset.channelBand)band=p.dataset.channelBand;render();window.scrollTo(0,0);return;}
 const b=e.target.closest('[data-band]');if(b){band=b.dataset.band;render();return;}
 const f=e.target.closest('[data-filter]');if(f){networkBand=f.dataset.filter;render();return;}
 const h=e.target.closest('[data-help]');if(h){const g=glossary[h.dataset.help];showSheet(`<h2>${g[0]}</h2><span class="pill">${g[2]}</span><p>${g[1]}</p><div class="hint-card"><p>${g[3]}</p></div>`);return;}
 const n=e.target.closest('[data-network]');if(n){const item=S.choices(data).find(x=>S.key(x.bssid)===S.key(n.dataset.network));if(item)details(item);return;}
 const a=e.target.closest('[data-action]');if(!a)return;
 switch(a.dataset.action){
 case 'close':detailContext=null;$('#sheet').close();break;
 case 'tool-back':toolBack();break;
 case 'connection':details(data.connection||{},true);break;
 case 'settings':settings();break;
 case 'roam-start':startRoam();break;
 case 'roam-stop':stopRoam();break;
 case 'roam-export':if(roamSession&&!roamSession.running){showSheet('<h2>导出漫游测试</h2><p>结果包含 SSID、BSSID、Ping 目标和切换时间。由你选择保存或分享的位置。</p><div class="sheet-actions"><button class="primary" data-action="confirm-roam-export">确认导出</button><button class="secondary" data-action="close">取消</button></div>');}break;
 case 'confirm-roam-export':$('#sheet').close();exportText(WifiRoaming.report(roamSession));break;
 case 'theme':if(WifiAppearance.mode()!=='system'){WifiAppearance.setMode(WifiAppearance.dark()?'light':'dark');syncAppearanceSettings();}break;
 case 'theme-system':WifiAppearance.setMode(WifiAppearance.mode()==='system'?(WifiAppearance.dark()?'dark':'light'):'system');syncAppearanceSettings();break;
 case 'scan':if(native)Android.scan();else toast('请在手机应用中扫描真实网络。');break;
 case 'permission':if(native)Android.requestPermissions();break;
 case 'wifi-settings':case 'location-settings':case 'app-settings':if(native)Android.openSettings(a.dataset.action);else toast('此入口在 Android 应用中打开系统设置。');break;
 case 'share-details':{const {n,live}=selectedDetail();pendingDetailReport='WiFi 明白 1.1.5 · '+(demo?'示例数据':'本机数据')+'\n'+(n.ssid||'隐藏网络')+'\n'+WifiDetails.report(n,live);showSheet('<h2>导出详细信息</h2><p>包含基本信息、运行状态与多链路字段，以及网络名称、热点标识。由你选择接收方。</p><div class="sheet-actions"><button class="primary" data-action="confirm-share-details">确认导出</button><button class="secondary" data-action="close">取消</button></div>');break;}
 case 'confirm-share-details':$('#sheet').close();exportText(pendingDetailReport);pendingDetailReport='';break;
 case 'share':showSheet('<h2>导出网络报告</h2><p>报告包含 Wi-Fi 名称、热点标识和本地地址。由你选择保存或分享的位置。</p><div class="sheet-actions"><button class="primary" data-action="confirm-share">确认导出</button><button class="secondary" data-action="close">取消</button></div>');break;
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
window.addEventListener('history-error',()=>toast('工具历史保存失败：本机空间不足，请导出并清理后重试'));
window.appBack=()=>{if($('#sheet').open){$('#sheet').close();return;}if(page==='learn'){page='professional';render();window.scrollTo(0,0);return;}if(page==='professional'&&Pro.back())return;if(page!=='overview'){Field.leave();page='overview';render();return;}if(native)Android.minimize();};
resetHistory();render();if(native)Android.refresh();
