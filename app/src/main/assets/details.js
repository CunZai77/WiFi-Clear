(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./core.js'):root.WifiCore,typeof module==='object'&&module.exports?require('./advanced.js'):root.WifiAdvanced);if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiDetails=api;})(typeof globalThis!=='undefined'?globalThis:this,function(C,A){
'use strict';
const missing='未获取',privateValue='手机未返回逐包参数';
const present=v=>v!==null&&v!==undefined&&v!=='';
const width=w=>w?(w===8080?'80+80':w)+' MHz':missing;
const rate=v=>Number.isFinite(v)&&v>0?v+' Mbps':missing;
const row=(label,code,value,note='')=>({label,code,value:present(value)?String(value):missing,note});
const group=(name,description,rows)=>({name,description,rows});
function manufacturer(s){if(!s)return missing;const aliases=[[/Tp-Link/i,'普联（TP-Link）'],[/Xiaomi/i,'小米'],[/Huawei/i,'华为'],[/Apple/i,'苹果'],[/Samsung/i,'三星'],[/ASUSTek/i,'华硕'],[/H3C/i,'新华三']];const alias=aliases.find(([re])=>re.test(s));return alias?alias[1]+'\n'+s:s;}
const technicalCodes=new Set(['SSID','BSSID','OUI','BSS Color','HT MCS','VHT MCS','HE MCS','EHT MCS','SU-MIMO','MU-MIMO','RSSI','OFDMA / OFDM','RU / MRU','MCS','NSS','GI','MLD','Link ID','PHY Rx','PHY Tx','BTM · 802.11v','FT · 802.11r','RM · 802.11k','PMF / MFP · 802.11w','FTM · 802.11mc','MLO · 802.11be','TPE / EIRP']);
function term(code){return ({'Modulation / QAM':'QAM','Tx power':'Tx','AP capability':'AP','Device Rx capability':'Rx','Device Tx capability':'Tx'})[code]||(technicalCodes.has(code)?code:'');}
function securityLabel(cap){
 if(!cap)return missing;
 if(/SAE/.test(cap)&&/PSK/.test(cap))return 'WPA2 / WPA3 个人版（PSK + SAE）';
 if(/SAE/.test(cap))return 'WPA3 个人版（SAE）';
 if(/OWE[-_]TRANSITION/.test(cap))return '增强开放过渡模式（OWE Transition）';
 if(/OWE/.test(cap))return '增强开放（OWE）';
 if(/EAP/.test(cap))return '企业认证（802.1X / EAP）';
 if(/PSK/.test(cap))return C.security(cap)+' 个人版（PSK）';
 return C.security(cap);
}
function capabilityText(cap){
 if(!cap)return missing;
 const items=[[/PSK/,'预共享密钥认证（PSK）'],[/SAE/,'密码认证（SAE）'],[/EAP/,'企业认证（EAP）'],[/OWE/,'增强开放加密（OWE）'],[/CCMP/,'加密套件（CCMP）'],[/GCMP/,'加密套件（GCMP）'],[/TKIP/,'较旧的加密套件（TKIP）'],[/ESS/,'基础设施网络（ESS）'],[/IBSS/,'自组网络（IBSS）']];
 return items.filter(([re])=>re.test(cap)).map(([,label])=>label).join('；')||'其余能力见原始标记，保留协议名称。';
}
function power(a){return a.txPower===null?'热点未广播 TPC 报告':a.txPower+' dBm（热点报告）';}
function powerLimit(a){return a.powerLimits.length?a.powerLimits.map(p=>(p.type===0?'本地 EIRP 上限':'终端 EIRP 上限')+(p.category?'（从属设备）':'')+'\n'+p.limits.map(l=>width(l.width)+'：'+(l.unconstrained?'未声明额外约束':l.dbm+' dBm')).join('；')).join('\n'):'未收到可解析的 EIRP 上限';}
const limitNote='来自热点的发射功率包络（TPE），是广播上限而非即时功率；不作为手机或路由器当前发射值。';
const modelNote='假设采用系统标识的 HE / EHT 格式，按全带宽、无打孔、非 OFDMA / RU 的速率公式匹配。使用热点 MCS 能力筛选，尚未确认本机支持全部候选。候选不是逐包实测；多组匹配时全部保留，不替手机猜选。';
function modelRows(n,a,dir,current){
 const p=current?A.rateCandidates(n,a,dir):{candidates:[],reason:'连接该热点后，按本机速率提供参考'};
 if(!p.candidates.length)return [row('速率推算参考','',p.reason,modelNote)];
 const values=(key,format=v=>v)=>[...new Set(p.candidates.map(x=>format(x[key])))].join('、');
 const fields=[['参考调制编码（非实测）','MCS','mcs',v=>p.tech+' MCS '+v],['参考调制方式（非实测）','Modulation / QAM','qam'],['参考编码率（非实测）','Coding rate','coding'],['参考空间流（非实测）','NSS','nss',v=>v+' 条'],['参考传输带宽（非实测）','Channel width','width',width],['参考保护间隔（非实测）','GI','gi',v=>v+' μs']];
 return [Object.assign(row('速率推算参考','',p.candidates.length+' 组匹配 · 非实测',modelNote),{estimate:true}),...fields.map(([label,code,key,f])=>Object.assign(row(label,code,values(key,f),''),{estimate:true})),Object.assign(row('完整候选组合','',p.candidates.map(x=>`${width(x.width)} · ${x.nss} 条流 · ${x.tech} MCS ${x.mcs}\n${x.qam} · ${x.coding} · GI ${x.gi} μs · ${x.mbps} Mbps`).join('\n\n'),'仅组合内参数相互对应，不交叉组合。'),{estimate:true})];
}
function estimate(p){return p?p.mbps.toFixed(1)+' Mbps（估算）':missing;}
function estimateNote(p){return p?`${p.tech} / ${width(p.width)} / ${p.nss} 条空间流 / MCS ${p.mcs} / 保护间隔 ${p.gi} 微秒；按全带宽估算，不是当前速率。`:'需要完整的热点 MCS 能力字段；不根据 Wi-Fi 代数猜测。';}
function model(n={},current=false){
 const a=A.analyze(n),m=a.mlo,g=C.geometry(n);const radioWidth=g.width?width(g.width):missing;
 const warn=n.ies?.length?'根据热点广播信息解析；能力不等于当前工作参数。':n.iesStatus==='api'?'此 Android 版本未提供公开的扫描信息元素接口。':'等待系统提供热点广播信息元素；缺失字段不会按“不支持”处理。';
 const nativeMlo=!!m?.address;
 const info=[
 group('网络身份','先确认这是哪一个热点。',[
 row('网络名称','SSID',n.ssid||'隐藏名称或尚未授权'),row('热点标识','BSSID',n.bssid),row('厂商前缀','OUI',n.oui||(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(n.bssid||'')?n.bssid.slice(0,8).replaceAll(':','-').toUpperCase():null)),row('设备厂商','Manufacturer',manufacturer(n.manufacturer),'离线地址注册库结果，不依据 Wi-Fi 名称猜测品牌；也不是路由器型号。')]),
 group('安全信息','加密协议保留通用缩写，其余说明使用中文。',[
 row('认证与加密类型','Security type',securityLabel(n.capabilities)),row('安全能力解读','',capabilityText(n.capabilities)),row('原始安全能力标记','Capabilities',n.capabilities,'这是系统返回的协议标记，PSK 指共享密码，SAE 指 WPA3 密码认证，CCMP 指一种加密套件。')]),
 group('无线频谱','区分主信道、占用宽度与能力上限。',[
 row('信标频率与主信道','Beacon',n.frequency?(n.frequency/1000).toFixed(3)+' GHz · 信道 '+(C.channel(n.frequency)??'未知'):missing),
 row('信道覆盖范围','All channels used',A.usedChannels(n).join('、')||missing,'按完整带宽的中心频率排列 20 MHz 子信道。来源：'+g.source+'；若存在打孔，下方另列禁用子信道。'),
 row('广播禁用的子信道','',g.disabledBitmap===null||g.disabledBitmap===undefined?'热点未提供打孔位图':g.disabledBitmap?A.usedChannels(n).filter((_,i)=>g.disabledBitmap&(1<<i)).join('、')||'位图与信道范围待核对':'未声明禁用子信道','EHT Operation 中的禁用子信道位图，不等于瞬时收发带宽。'),
 row('当前广播信道宽度','Channel width · current',radioWidth,'热点广播的宽度；不等于当前每个收发数据包的带宽。'),
 row('支持的最大信道宽度','Channel width · max',width(a.maxWidth),'来自 HT / VHT / HE / EHT 能力；80+80 MHz 的总宽度计为 160 MHz。'),
 row('网络颜色编号','BSS Color',a.bssColor?''+a.bssColor.value+(a.bssColor.disabled?'（已禁用）':'') :missing,'Wi-Fi 6/7 用于区分邻近网络的编号，不是界面颜色。'),
 row('热点报告的发射功率','Transmit power',power(a),'来自 TPC Report；收到报告才显示数值，与下方功率上限分开。'),
 row('广播发射功率上限','TPE / EIRP',powerLimit(a),limitNote)]),
 group('无线传输能力','这些是热点支持的能力，不是实时收发参数。',[
 row('支持的无线技术','Supported technologies',a.technologies.slice().reverse().join('\n')||missing),
 row('基础速率','Basic rates',a.basic.length?a.basic.join('、')+' Mbps':missing,'热点要求终端支持的传统速率。'),
 row('其他支持速率','Additional rates',a.additional.length?a.additional.join('、')+' Mbps':missing),
 row('Wi-Fi 4 支持的调制编码','HT MCS',A.mcsText(a.mcs.ht)),row('Wi-Fi 5 支持的调制编码','VHT MCS',A.mcsText(a.mcs.vht)),row('Wi-Fi 6 支持的调制编码','HE MCS',A.mcsText(a.mcs.he)),row('Wi-Fi 7 支持的调制编码','EHT MCS',A.mcsText(a.mcs.eht)),
 row('单用户多流传输','SU-MIMO',a.maxNss?'最多 '+a.maxNss+' 条空间流':missing,'广播的接收/发送 MCS 映射上限。空间流数不等于天线数，不将它标为未经确认的 4×4。'),
 row('多用户多流传输','MU-MIMO',A.support(a.mu),'从多用户波束成形或上行 MU-MIMO 能力位判断；并发用户数未公开。')]),
 group('漫游与扩展能力','“未声明支持”与“未获取”是两种不同状态。',[
 row('网络切换引导','BTM · 802.11v',A.support(a.btm),'让路由器建议终端切换到更合适的热点。'),
 row('快速漫游','FT · 802.11r',A.support(a.ft)),row('无线资源测量','RM · 802.11k',A.support(a.rm)),row('管理帧保护','PMF / MFP · 802.11w',a.pmf),row('精确时间测距','FTM · 802.11mc',A.support(a.ftm)),row('多链路运行','MLO · 802.11be',nativeMlo?'已识别多链路热点\n'+m.address:missing,'Wi-Fi 7 不自动等于已建立多链路连接。')])];
 const currentNote=current?'系统报告的是当前连接速率；MLO 下可能对应信号最强链路。':'此热点未与本机建立当前连接；运行速率不以扫描值代替。';
 const oper=[group('信号状态',currentNote,[row('接收信号强度','RSSI',C.validRssi(n.rssi)?n.rssi+' dBm':missing,current?'来自当前连接。':'来自本次扫描记录。'),row('热点报告的发射功率','Tx power',power(a),'热点广播的 TPC 报告，不是手机即时发射功率。'),row('广播发射功率上限','TPE / EIRP',powerLimit(a),limitNote)])];
 for(const dir of ['rx','tx']){
 const rx=dir==='rx',ap=a.rates[rx?'tx':'rx'];
 const unreported=(label,code,note='')=>Object.assign(row(label,code,current?privateValue:'未连接该热点',note),{deferred:true});
 oper.push(group(rx?'接收方向 · 路由器 → 本机':'发送方向 · 本机 → 路由器','连接速率由系统读取；黄色参考项是公式推算，不是实时测量。',[
 row('当前物理连接速率',rx?'PHY Rx':'PHY Tx',current?rate(n[dir+'Speed']):'未连接该热点'),
 row('热点当前广播带宽','Channel width',radioWidth,'来自 '+g.source+'；单次数据包可能只使用其中一部分。'),
 row('热点能力最高速率','AP capability',estimate(ap),estimateNote(ap)),row('本机能力最高速率',rx?'Device Rx capability':'Device Tx capability',current?rate(n[rx?'maxRxSpeed':'maxTxSpeed']):'未连接该热点',current?(n.deviceModel||'本机')+' · Android 提供的连接能力值，不代表整机全部频段的理论总和。':'只有当前连接才能读取本机对应的连接能力。'),
 ...modelRows(n,a,dir,current),
 unreported('当前多址传输方式','OFDMA / OFDM','手机连接接口未返回逐包 PPDU / OFDMA 调度信息。'),
 unreported('当前资源单元','RU / MRU','例如 484+242-tone；速率不能唯一确定资源单元。'),
 unreported('当前调制编码索引','MCS'),unreported('当前调制方式','Modulation / QAM'),unreported('当前编码率','Coding rate'),unreported('当前空间流数量','NSS'),unreported('当前数据传输带宽','Channel width','热点广播宽度为 '+radioWidth+'，与逐包带宽分别显示。'),unreported('当前保护间隔','GI')
 ]));}
 const mlo=[group('多链路设备','一个多链路设备可以广播多个热点；关联数不等于同时工作上限。',[
 row('多链路设备地址','MLD',m?.address?'热点（AP） '+m.address:'未收到有效 MLD 地址','已过滤全零、广播和系统占位地址；尚未确认不等于不支持 MLO。'),
 row('支持的增强多链路模式','Supported modes',m?.modes===null||m?.modes===undefined?'等待多链路能力广播':m.modes.length?m.modes.join('\n'):'未声明 EMLSR / EMLMR','这是广播能力，不代表当前启用了该模式，也不据此推断 STR / NSTR。'),
 row('最多同时工作的链路数','Maximum simultaneous links',m?.maxLinks,'由 MLD 能力字段解析，和下方附属热点数量分别显示。'),
 row('附属热点数量','Affiliated signals',m?.links?.length?m.links.length:missing,'来自本次收到的链路列表；广播或扫描可能只提供部分链路。'),
 row('本机已关联的链路数','Associated links',current&&present(m?.associatedCount)?m.associatedCount:missing,'来自 Android 14+ 连接接口。'),
 row('当前热点的链路编号','Link ID',m?.linkId>=0?m.linkId:missing)
 ])];
 return {info,oper,mlo,links:m?.links||[],analysis:a,note:warn};
}
function report(n,current){const m=model(n,current);return ['基本信息（INFO）','运行状态（OPER）','多链路（MLO）'].map((name,i)=>name+'\n'+m[['info','oper','mlo'][i]].map(g=>g.name+'\n'+g.rows.map(r=>r.label+(term(r.code)?'（'+term(r.code)+'）':'')+'：'+r.value+(r.note?'（'+r.note+'）':'')).join('\n')).join('\n')).join('\n\n')+'\n附属链路：\n'+m.links.map(l=>'链路 '+l.id+' / '+(l.bssid||'地址未提供')+' / '+(l.state||'状态未提供')).join('\n');}
return {model,report,term,securityLabel,capabilityText};
});
