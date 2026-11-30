(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiProfessional=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const tools=[
 ['walk','边走边测','无线','平面校准、沿途信号、Ping 与轨迹结果','location'],
 ['discovery','终端查找','无线','查找当前 Wi-Fi 子网的响应终端','radar'],
 ['cameras','可疑摄像头检测','安防','RTSP 等响应服务线索，逐台核查','shield'],
 ['attenuation','衰减测试','无线','同一热点参考点与当前位置的 RSSI 差','location'],
 ['aptest','AP 干扰测试','无线','同频/邻频开关、阈值与多次采样','chart'],
 ['speedtest','网速测试','运维','内网 iPerf3 上下行、时长与并发流','bolt'],
 ['storage','录像容量计算器','安防','码率、路数、保留天数与磁盘余量','grid'],
 ['focal','摄像机焦距','安防','传感器尺寸、距离与横向覆盖估算','radar'],
 ['bandwidth','带宽计算','工程','并发码率、传输开销与上行预算','chart'],
 ['wifiview','Wi-Fi 查看','无线','原 INFO / OPER / MLO 与附近热点','wifi'],
 ['health','网络体检','运维','四项诊断与展开式结果，问题逐项定位','shield'],
 ['survey','工程勘测','无线','相机平面校准、真实 AR 轨迹与点位照片','location'],
 ['acceptance','验收测试','无线','信号、Ping、网页与下载四项逐步验收','check'],
 ['coverage','覆盖测试','无线','导入图纸、布置点位与真实 RSSI 着色','location'],
 ['interference','干扰测试','无线','扫描重叠、同信道信号与现场留档','chart'],
 ['publicip','公网 IP 查询','工程','指定 IPv4 / Wi-Fi 出口、运营商与 IP 位置','info'],
 ['mac','MAC 地址查询','工程','本机离线厂商前缀库与地址类型','radar'],
 ['poe','PoE 计算器','工程','端口能力、供电预算和预留余量','bolt'],
 ['bridge','网桥高度计算器','工程','第一菲涅耳区净空与地球曲率估算','location'],
 ['subnet','子网掩码计算器','工程','CIDR、掩码、网络、广播和主机范围','grid'],
 ['ping','Ping 测试','运维','ICMP 逐次 RTT、成功和未响应','wifi'],
 ['telnet','Telnet','运维','内置交互终端 · 明文协议','book'],
 ['ssh','SSH','运维','内置 SSH2 终端 · SHA256 主机指纹校验','shield'],
 ['trace','Tracert','运维','UDP 递增 TTL 与 ICMP 路由回应','roam'],
 ['ports','端口扫描','运维','域名 / IPv4，完整端口范围与进度','radar']
].map(([id,title,category,note,icon])=>({id,title,category,note,icon}));
function ipv4(s){if(typeof s!=='string'||!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s))throw Error('请输入有效 IPv4 地址');const p=s.split('.').map(Number);if(p.some(x=>x>255))throw Error('IPv4 每一段必须为 0 至 255');return p.reduce((n,x)=>n*256+x,0);}
function ip(n){return [24,16,8,0].map(i=>Math.floor(n/2**i)%256).join('.');}
function prefix(v){if(/^\d{1,2}$/.test(String(v))&&Number(v)<=32)return Number(v);const n=ipv4(String(v)),bits=n.toString(2).padStart(32,'0');if(!/^1*0*$/.test(bits))throw Error('子网掩码的 1 必须连续');return bits.indexOf('0')<0?32:bits.indexOf('0');}
function subnet(address,mask){const n=ipv4(address),p=prefix(mask),size=2**(32-p),network=Math.floor(n/size)*size,broadcast=network+size-1;return {prefix:p,mask:ip(2**32-size),wildcard:ip(size-1),network:ip(network),broadcast:p<31?ip(broadcast):'不使用广播地址',first:ip(p<31?network+1:network),last:ip(p<31?broadcast-1:broadcast),hosts:p<31?size-2:size,total:size,cidr:ip(network)+'/'+p};}
const standards={af:{name:'IEEE 802.3af · Type 1',pse:15.4,pd:12.95},at:{name:'IEEE 802.3at · Type 2',pse:30,pd:25.5},bt3:{name:'IEEE 802.3bt · Type 3',pse:60,pd:51},bt4:{name:'IEEE 802.3bt · Type 4',pse:90,pd:71.3}};
function number(v,min,max,label){const n=typeof v==='number'?v:Number(String(v).trim());if(String(v).trim()===''||!Number.isFinite(n)||n<min||n>max)throw Error(label+'超出有效范围');return n;}
function poe(type,watts,quantity,budget,ports,reserve){const s=standards[type];if(!s)throw Error('请选择 PoE 标准');watts=number(watts,.1,200,'单台功耗');quantity=number(quantity,1,96,'设备数量');ports=number(ports,1,96,'交换机端口数');if(!Number.isInteger(quantity)||!Number.isInteger(ports))throw Error('设备与端口数量应为整数');budget=number(budget,1,10000,'PoE 总预算');reserve=number(reserve,0,50,'余量百分比');const required=watts*quantity*s.pse/s.pd,available=budget*(1-reserve/100);return {standard:s.name,pse:s.pse,pd:s.pd,pdTotal:watts*quantity,required,available,remaining:available-required,perPort:watts<=s.pd,portCount:quantity<=ports,pass:watts<=s.pd&&quantity<=ports&&required<=available};}
function bridge(distance,frequency,obstacle,k,clearance){distance=number(distance,.01,100,'链路距离 km');frequency=number(frequency,.1,100,'频率 GHz');obstacle=number(obstacle,0,1000,'中点障碍物高度 m');k=number(k,.5,3,'有效地球半径系数');clearance=number(clearance,60,100,'净空百分比');const radius=8.66*Math.sqrt(distance/frequency),bulge=distance*distance/(51*k);return {radius,clearance:radius*clearance/100,bulge,height:obstacle+bulge+radius*clearance/100};}
function mac(value,vendors={}){const h=String(value||'').replace(/[:.\-]/g,'').toUpperCase();if(!/^[A-F0-9]{12}$/.test(h))throw Error('请输入完整 MAC 地址');const bytes=h.match(/../g),first=parseInt(bytes[0],16),group=!!(first&1),local=!!(first&2);let vendor=group?'组播／广播地址，不作厂商判定':local?'本地管理地址，不作厂商判定':'离线厂商库未收录';if(!group&&!local)for(const len of [9,7,6])if(vendors[h.slice(0,len)]){vendor=vendors[h.slice(0,len)];break;}return {mac:bytes.join(':'),oui:bytes.slice(0,3).join('-'),group,local,vendor};}
function ports(text){const all=new Set();if(typeof text!=='string'||text.length>2048)throw Error('端口列表过长');for(const piece of text.split(',')){if(!/^\s*\d{1,5}(\s*-\s*\d{1,5})?\s*$/.test(piece))throw Error('端口格式有误');const range=piece.trim().split('-').map(Number),a=range[0],b=range[1]??a;if(a<1||b>65535||b<a||b-a>=256)throw Error('端口应为 1 至 65535，每次最多 256 个');for(let p=a;p<=b;p++){all.add(p);if(all.size>256)throw Error('每次最多 256 个 TCP 端口');}}return [...all].sort((a,b)=>a-b);}
function pingStats(rows){const sent=rows.filter(x=>x.sent).length,ok=rows.filter(x=>x.sent&&x.status==='ok'&&Number.isFinite(x.ms)&&x.ms>=0),unanswered=rows.filter(x=>x.sent&&x.status!=='ok').length,avg=ok.length?ok.reduce((n,r)=>n+r.ms,0)/ok.length:null;return {sent,received:ok.length,unanswered,loss:sent?unanswered/sent*100:null,avg,max:ok.length?Math.max(...ok.map(x=>x.ms)):null,errors:rows.filter(x=>x.status==='error').length};}
function acceptance(connection,rows,limits){const s=pingStats(rows),r=connection.rssi;const checks=[{name:'接收信号 RSSI',value:Number.isFinite(r)?r+' dBm':'未获取',pass:Number.isFinite(r)&&r>=limits.rssi,known:!!connection.connected&&Number.isFinite(r)},{name:'Ping 平均 RTT',value:s.avg===null?'未测':s.avg.toFixed(1)+' ms',pass:s.avg!==null&&s.avg<=limits.latency,known:s.received>=1},{name:'Ping 未响应率',value:s.loss===null?'未测':s.loss.toFixed(1)+'%',pass:s.loss!==null&&s.loss<=limits.loss,known:s.sent>=5}];return {checks,status:checks.some(c=>!c.known)?'待完成测量':checks.every(c=>c.pass)?'所选指标通过':'所选指标未通过'};}
function cleanTerminal(s){return String(s).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g,'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');}
function pointColor(r){return !Number.isFinite(r)?'none':r>=-60?'good':r>=-67?'fair':r>=-75?'weak':'bad';}
function coverage(records){const map={};for(const r of records)if(['coverage','survey'].includes(r.kind)&&/^[A-E][1-5]$/.test(r.point)&&r.connection?.connected)map[r.point]=r;return map;}
function health(data){const c=data.connection||{};return [{name:'Wi-Fi 连接',value:c.connected?'已连接':'未连接'},{name:'本机 IPv4',value:c.ip||'未获取'},{name:'网关',value:c.gateway||'未获取'},{name:'SSID / BSSID',value:(c.ssid||'未获取')+' / '+(c.bssid||'未获取')},{name:'接收信号',value:Number.isFinite(c.rssi)?c.rssi+' dBm':'未获取'},{name:'扫描记录',value:(data.networks||[]).length+' 个热点；不把数量直接当拥堵'}];}
function interference(data,C){const n=(data.networks||[]).filter(n=>n.ageMs<=120000&&Number.isFinite(n.rssi)),b=data.connection?.bssid,current=n.find(x=>x.bssid===b)||data.connection;const same=current?.frequency?n.filter(x=>x.bssid!==b&&x.frequency===current.frequency):[];return {fresh:n.length,sameChannel:same.length,strongSame:same.filter(x=>x.rssi>=-67).length,overlap:current?.frequency?C.overlapScore(current.frequency,n.filter(x=>x.bssid!==b)):null};}
return {tools,number,ipv4,ip,prefix,subnet,standards,poe,bridge,mac,ports,pingStats,acceptance,cleanTerminal,pointColor,coverage,health,interference};
});
