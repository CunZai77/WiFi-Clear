(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiProfessional=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';const I18N=typeof WifiI18n!=='undefined'?WifiI18n:require('./i18n.js'),T=I18N.t;
// Tool table: id, title key (or a protocol name kept as is), category id, note key, icon.
const tools=[
 ['walk','tool.walk','wireless','tool.walk.desc','location'],
 ['discovery','tool.discovery','wireless','tool.discovery.desc','radar'],
 ['cameras','tool.cameras','security','tool.cameras.desc','shield'],
 ['attenuation','tool.attenuation','wireless','tool.attenuation.desc','location'],
 ['aptest','tool.aptest','wireless','tool.aptest.desc','chart'],
 ['speedtest','tool.speedtest','ops','tool.speedtest.desc','bolt'],
 ['storage','tool.storage','security','tool.storage.desc','grid'],
 ['focal','tool.focal','security','tool.focal.desc','radar'],
 ['bandwidth','tool.bandwidth','engineering','tool.bandwidth.desc','chart'],
 ['wifiview','tool.wifiview','wireless','tool.wifiview.desc','wifi'],
 ['health','tool.health','ops','tool.health.desc','shield'],
 ['survey','tool.survey','wireless','tool.survey.desc','location'],
 ['acceptance','tool.acceptance','wireless','tool.acceptance.desc','check'],
 ['coverage','tool.coverage','wireless','tool.coverage.desc','location'],
 ['interference','tool.interference','wireless','tool.interference.desc','chart'],
 ['publicip','tool.publicip','engineering','tool.publicip.desc','info'],
 ['mac','tool.mac','engineering','tool.mac.desc','radar'],
 ['poe','tool.poe','engineering','tool.poe.desc','bolt'],
 ['bridge','tool.bridge','engineering','tool.bridge.desc','location'],
 ['subnet','tool.subnet','engineering','tool.subnet.desc','grid'],
 ['ping','tool.ping','ops','tool.ping.desc','wifi'],
 ['telnet','Telnet','ops','tool.telnet.desc','book'],
 ['ssh','SSH','ops','tool.ssh.desc','shield'],
 ['trace','Tracert','ops','tool.trace.desc','roam'],
 ['ports','tool.ports','ops','tool.ports.desc','radar']
].map(([id,title,cat,note,icon])=>({id,cat,icon,get title(){return title.startsWith('tool.')?T(title):title;},get category(){return T('cat.'+cat);},get note(){return T(note);}}));
// Titles, categories and notes are getters so they follow a language change without reloading.
function ipv4(s){if(typeof s!=='string'||!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s))throw Error(T('val.ipv4'));const p=s.split('.').map(Number);if(p.some(x=>x>255))throw Error(T('val.ipv4Octet'));return p.reduce((n,x)=>n*256+x,0);}
function ip(n){return [24,16,8,0].map(i=>Math.floor(n/2**i)%256).join('.');}
function prefix(v){if(/^\d{1,2}$/.test(String(v))&&Number(v)<=32)return Number(v);const n=ipv4(String(v)),bits=n.toString(2).padStart(32,'0');if(!/^1*0*$/.test(bits))throw Error(T('val.maskContiguous'));return bits.indexOf('0')<0?32:bits.indexOf('0');}
function subnet(address,mask){const n=ipv4(address),p=prefix(mask),size=2**(32-p),network=Math.floor(n/size)*size,broadcast=network+size-1;return {prefix:p,mask:ip(2**32-size),wildcard:ip(size-1),network:ip(network),broadcast:p<31?ip(broadcast):T('val.noBroadcast'),first:ip(p<31?network+1:network),last:ip(p<31?broadcast-1:broadcast),hosts:p<31?size-2:size,total:size,cidr:ip(network)+'/'+p};}
const standards={af:{name:'IEEE 802.3af · Type 1',pse:15.4,pd:12.95},at:{name:'IEEE 802.3at · Type 2',pse:30,pd:25.5},bt3:{name:'IEEE 802.3bt · Type 3',pse:60,pd:51},bt4:{name:'IEEE 802.3bt · Type 4',pse:90,pd:71.3}};
function number(v,min,max,label){const n=typeof v==='number'?v:Number(String(v).trim());if(String(v).trim()===''||!Number.isFinite(n)||n<min||n>max)throw Error(T('val.outOfRange',{label}));return n;}
function poe(type,watts,quantity,budget,ports,reserve){const s=standards[type];if(!s)throw Error(T('val.choosePoe'));watts=number(watts,.1,200,T('calc.devicePower'));quantity=number(quantity,1,96,T('common.deviceCount'));ports=number(ports,1,96,T('calc.switchPorts'));if(!Number.isInteger(quantity)||!Number.isInteger(ports))throw Error(T('val.integerCounts'));budget=number(budget,1,10000,T('calc.poeBudget'));reserve=number(reserve,0,50,T('calc.reservePct'));const required=watts*quantity*s.pse/s.pd,available=budget*(1-reserve/100);return {standard:s.name,pse:s.pse,pd:s.pd,pdTotal:watts*quantity,required,available,remaining:available-required,perPort:watts<=s.pd,portCount:quantity<=ports,pass:watts<=s.pd&&quantity<=ports&&required<=available};}
function bridge(distance,frequency,obstacle,k,clearance){distance=number(distance,.01,100,T('calc.distanceKm'));frequency=number(frequency,.1,100,T('common.freqGhz'));obstacle=number(obstacle,0,1000,T('calc.obstacleHeight'));k=number(k,.5,3,T('common.kFactor'));clearance=number(clearance,60,100,T('calc.clearancePct'));const radius=8.66*Math.sqrt(distance/frequency),bulge=distance*distance/(51*k);return {radius,clearance:radius*clearance/100,bulge,height:obstacle+bulge+radius*clearance/100};}
function mac(value,vendors={}){const h=String(value||'').replace(/[:.\-]/g,'').toUpperCase();if(!/^[A-F0-9]{12}$/.test(h))throw Error(T('val.fullMac'));const bytes=h.match(/../g),first=parseInt(bytes[0],16),group=!!(first&1),local=!!(first&2);let vendor=group?T('mac.multicast'):local?T('mac.local'):T('common.notInOui');if(!group&&!local)for(const len of [9,7,6])if(vendors[h.slice(0,len)]){vendor=vendors[h.slice(0,len)];break;}return {mac:bytes.join(':'),oui:bytes.slice(0,3).join('-'),group,local,vendor};}
function ports(text){const all=new Set();if(typeof text!=='string'||text.length>2048)throw Error(T('val.portListLong'));for(const piece of text.split(',')){if(!/^\s*\d{1,5}(\s*-\s*\d{1,5})?\s*$/.test(piece))throw Error(T('val.portFormat'));const range=piece.trim().split('-').map(Number),a=range[0],b=range[1]??a;if(a<1||b>65535||b<a||b-a>=256)throw Error(T('val.portRange256'));for(let p=a;p<=b;p++){all.add(p);if(all.size>256)throw Error(T('val.max256'));}}return [...all].sort((a,b)=>a-b);}
function pingStats(rows){const sent=rows.filter(x=>x.sent).length,ok=rows.filter(x=>x.sent&&x.status==='ok'&&Number.isFinite(x.ms)&&x.ms>=0),unanswered=rows.filter(x=>x.sent&&x.status!=='ok').length,avg=ok.length?ok.reduce((n,r)=>n+r.ms,0)/ok.length:null;return {sent,received:ok.length,unanswered,loss:sent?unanswered/sent*100:null,avg,max:ok.length?Math.max(...ok.map(x=>x.ms)):null,errors:rows.filter(x=>x.status==='error').length};}
function acceptance(connection,rows,limits){const s=pingStats(rows),r=connection.rssi;const checks=[{name:T('common.rssiReceived'),value:Number.isFinite(r)?r+' dBm':T('common.notAvailable'),pass:Number.isFinite(r)&&r>=limits.rssi,known:!!connection.connected&&Number.isFinite(r)},{name:T('accept.pingAvg'),value:s.avg===null?T('common.notMeasured'):s.avg.toFixed(1)+' ms',pass:s.avg!==null&&s.avg<=limits.latency,known:s.received>=1},{name:T('accept.pingUnanswered'),value:s.loss===null?T('common.notMeasured'):s.loss.toFixed(1)+'%',pass:s.loss!==null&&s.loss<=limits.loss,known:s.sent>=5}];return {checks,status:checks.some(c=>!c.known)?T('accept.pending'):checks.every(c=>c.pass)?T('accept.passed'):T('accept.failed')};}
function cleanTerminal(s){return String(s).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g,'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');}
function pointColor(r){return !Number.isFinite(r)?'none':r>=-60?'good':r>=-67?'fair':r>=-75?'weak':'bad';}
function coverage(records){const map={};for(const r of records)if(['coverage','survey'].includes(r.kind)&&/^[A-E][1-5]$/.test(r.point)&&r.connection?.connected)map[r.point]=r;return map;}
function health(data){const c=data.connection||{};return [{name:T('health.wifiConnection'),value:c.connected?T('common.connected'):T('common.notConnected')},{name:T('health.localIpv4'),value:c.ip||T('common.notAvailable')},{name:T('common.gateway'),value:c.gateway||T('common.notAvailable')},{name:'SSID / BSSID',value:(c.ssid||T('common.notAvailable'))+' / '+(c.bssid||T('common.notAvailable'))},{name:T('health.receivedSignal'),value:Number.isFinite(c.rssi)?c.rssi+' dBm':T('common.notAvailable')},{name:T('common.scanRecord'),value:T('health.apCount',{length:(data.networks||[]).length})}];}
function interference(data,C){const n=(data.networks||[]).filter(n=>n.ageMs<=120000&&Number.isFinite(n.rssi)),b=data.connection?.bssid,current=n.find(x=>x.bssid===b)||data.connection;const same=current?.frequency?n.filter(x=>x.bssid!==b&&x.frequency===current.frequency):[];return {fresh:n.length,sameChannel:same.length,strongSame:same.filter(x=>x.rssi>=-67).length,overlap:current?.frequency?C.overlapScore(current.frequency,n.filter(x=>x.bssid!==b)):null};}
return {tools,number,ipv4,ip,prefix,subnet,standards,poe,bridge,mac,ports,pingStats,acceptance,cleanTerminal,pointColor,coverage,health,interference};
});
