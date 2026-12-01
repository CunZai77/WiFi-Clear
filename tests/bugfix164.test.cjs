const L10N=require('./i18n-context.cjs');
const fs=require('fs'),vm=require('vm'),A=require('node:assert/strict'),path=require('path');const D=path.join(__dirname,'../app/src/main/assets');let n=0;function t(name,fn){fn();console.log('PASS '+name);n++;}
const P=require(D+'/professional.js'),C=require(D+'/core.js'),S=require(D+'/suite.js'),F=require(D+'/fieldwork.js'),R=require(D+'/roaming.js');
function setup(){let storage={},sent=null,toasts=[];const ctx=L10N.with({WifiProfessional:P,WifiCore:C,WifiSuite:S,WifiFieldwork:F,WifiSurvey:require(D+'/survey.js'),WifiRoaming:R,localStorage:{getItem:k=>storage[k]||null,setItem:(k,v)=>storage[k]=v},document:{querySelector:()=>null},Date,JSON,console,URL,Blob,setTimeout,setInterval,clearInterval,confirm:()=>true,Android:{startSuite:s=>sent=JSON.parse(s),runProfessional:s=>sent=JSON.parse(s),stopProfessional(){},stopSuite(){}}});vm.createContext(ctx);for(const f of ['tool-history.js','suite-ui.js','fieldwork-ui.js','video-tools.js','professional-ui.js'])vm.runInContext(fs.readFileSync(D+'/'+f,'utf8'),ctx);const env={data:()=>({connection:{connected:true,ssid:'lab',bssid:'10:20:30:40:50:60',rssi:-45,frequency:5180,gateway:'192.168.0.1',ip:'192.168.0.2'},networks:[]}),demo:()=>false,render(){},toast:x=>toasts.push(x),otherBusy:()=>false,roamingBusy:()=>false,showSheet(){},scan(){},arView:()=>'<p>CAMERA</p>'};return {ctx,env,storage,cfg:()=>sent,toasts};}
const action=(u,p,a)=>u.click({target:{closest:s=>s===`[data-${p}-action]`?{dataset:{[p+'Action']:a}}:null}});const input=(u,p,k,value)=>u.input({target:{dataset:{[p+'Input']:k},value}});
t('back removes selected tool and restores grid',()=>{const x=setup(),u=x.ctx.WifiProfessionalUI.create(x.env);u.openTool('subnet','');A(u.view().includes('back-tools'));A(!u.view().includes('pro-picker'));A(u.back());A.equal((u.view().match(/data-pro-tool=/g)||[]).length,25);A(!u.back());});
t('speed form has no external endpoints',()=>{const x=setup(),u=x.ctx.WifiSuiteUI.create(x.env),h=u.detail('speedtest');A(!h.includes('data-suite-input="download"'));A(!h.includes('data-suite-input="upload"'));A(!h.includes('value="https"'));});
for(const host of ['192.168.0.20','10.0.0.3','172.16.4.5','172.31.255.254','169.254.1.1'])t('LAN accepts '+host,()=>A.equal(S.lanHost(host),host));
for(const host of ['8.8.8.8','example.com','127.0.0.1','172.32.1.1','192.168.1.999','https://a:b@host',''])t('LAN rejects '+host,()=>A.throws(()=>S.lanHost(host)));
t('old mode cannot enable external speed',()=>{const x=setup(),u=x.ctx.WifiSuiteUI.create(x.env);u.detail('speedtest');input(u,'suite','speedMode','https');input(u,'suite','target','192.168.0.20');action(u,'suite','run');A.equal(x.cfg().mode,'iperf');A(!('download' in x.cfg()));A.equal(JSON.parse(x.storage['lan-server-v1']).server,'192.168.0.20');});
t('survey removes camera panel; standalone walk remains',()=>{const x=setup(),u=x.ctx.WifiFieldworkUI.create(x.env);A(!u.detail('survey').includes('field-ar'));A(!u.detail('survey').includes('CAMERA'));A(P.tools.some(t=>t.id==='walk'));});
t('acceptance has no duplicated engineering workspace',()=>{const x=setup(),u=x.ctx.WifiFieldworkUI.create(x.env);const h=u.detail('acceptance');A(!h.includes('field-workspace'));A(!h.includes('导入图纸'));A(h.includes('内网实际下载速率'));});
t('field config uses LAN not HTTPS',()=>{const x=setup(),u=x.ctx.WifiFieldworkUI.create(x.env);u.detail('survey');input(u,'field','server','192.168.0.20');action(u,'field','start-check');A.equal(x.cfg().lanServer,'192.168.0.20');A(!('url' in x.cfg()));});
t('health dedicated sections use measured/unknown statuses',()=>{const x=setup(),u=x.ctx.WifiSuiteUI.create(x.env),h=u.detail('health');for(const label of ['安全检测','信号强度','网速测试 · 仅内网','网络延迟','干扰测试','网页流畅度','网络信息'])A(h.includes(label));A(h.includes('未检测'));A(!h.includes('field-workspace'));});
t('history immutable and redacts secrets',()=>{const x=setup(),v={demo:false,devices:[{n:1}],password:'secret',line:'cmd',terminal:'output'};x.ctx.WifiToolHistory.add('poe',v,'x');v.devices.length=0;const r=x.ctx.WifiToolHistory.read()[0];A.equal(r.payload.devices.length,1);A(!('password' in r.payload));A(!('terminal' in r.payload));A(!('line' in r.payload));});
t('history dedupes completed event ID',()=>{const x=setup();x.ctx.WifiToolHistory.add('ping',{},'x');x.ctx.WifiToolHistory.add('ping',{done:true},'x');A.equal(x.ctx.WifiToolHistory.read().length,1);});
t('Suite completion automatically persisted',()=>{const x=setup(),u=x.ctx.WifiSuiteUI.create(x.env);u.detail('ping');u.onEvent({type:'start',id:'a',kind:'ping',target:'192.168.0.1'});u.onEvent({type:'row',id:'a',sent:true,status:'ok',ms:2});u.onEvent({type:'done',id:'a',reason:'测试完成'});A.equal(x.ctx.WifiToolHistory.read()[0].tool,'ping');});
t('discovery updates single device and preserves SSDP alive',()=>{const x=setup(),u=x.ctx.WifiVideoTools.create(x.env);u.detail('discovery');u.onEvent({type:'start',kind:'discovery',id:'d',total:254});u.onEvent({type:'row',id:'d',ip:'192.168.0.3',alive:true,ssdp:true});A(u.detail('discovery').includes('192.168.0.3'));u.onEvent({type:'row',id:'d',ip:'192.168.0.3',alive:false,open:[]});A.equal((u.detail('discovery').match(/class="device-card"/g)||[]).length,1);u.onEvent({type:'done',id:'d',reason:'停止'});A.equal(x.ctx.WifiToolHistory.read()[0].tool,'discovery');});
t('Telnet no fingerprint required; SSH can discover',()=>{const x=setup(),u=x.ctx.WifiProfessionalUI.create(x.env);u.openTool('telnet','192.168.0.20');A(!u.view().includes('data-pro-field="fingerprint"'));u.openTool('ssh','192.168.0.20');A(u.view().includes('read-hostkey'));A(u.view().includes('已确认的主机指纹'));});
t('professional glossary preserves terms and has >=35 entries',()=>{const s=fs.readFileSync(D+'/app.js','utf8');const a=s.indexOf('function glossary(){'),b=s.indexOf('function val(',a);const c=L10N.with({});vm.runInNewContext(s.slice(a,b)+';this.g=glossary()',c);A(Object.keys(c.g).length>=35);for(const term of ['SHA256','iPerf3','OFDMA','RTT','CIDR','PoE','MLD','RTSP'])A(JSON.stringify(c.g).includes(term));});
function cameraScan(u,rows){
 u.onEvent({type:'start',id:'camera-scan',kind:'cameras',total:254});
 for(const row of rows)u.onEvent({type:'row',id:'camera-scan',open:[],alive:true,...row});
 u.onEvent({type:'done',id:'camera-scan',reason:'测试完成'});
}
t('camera page automatically labels a name returned by local DNS',()=>{
 const x=setup(),u=x.ctx.WifiVideoTools.create(x.env);
 u.detail('cameras');
 cameraScan(u,[{ip:'192.168.0.19',icmp:true},{ip:'192.168.0.20',icmp:true,refused:[554,8554,8000],deviceName:'chuangmi-camera-lab.lan'}]);
 const h=u.detail('cameras');
 A.equal((h.match(/class="device-card has-camera-clue"/g)||[]).length,1);
 A(h.includes('有摄像头线索 1 台'));A(h.includes('本地 DNS · chuangmi-camera-lab.lan'));
 A(h.includes('TCP 拒绝连接响应'));A(h.includes('类型未知'));
 A(h.indexOf('has-camera-clue')<h.indexOf('192.168.0.19'));
 A(!h.includes('data-camera-router'));A.equal(x.cfg(),null);
 let exported;
 x.ctx.Android.exportProject=raw=>{exported=JSON.parse(raw);};
 action(u,'extra','export-discovery');
 A.equal(exported.results.find(row=>row.ip==='192.168.0.20').cameraClues[0],'本地 DNS 主机名有摄像头线索');
 A.equal(exported.results.find(row=>row.ip==='192.168.0.19').cameraCandidate,false);
});
t('camera filter includes advertised devices and either kind of open port evidence',()=>{
 const x=setup(),u=x.ctx.WifiVideoTools.create(x.env);
 u.detail('cameras');
 cameraScan(u,[{ip:'192.168.0.9',open:[8000]},{ip:'192.168.0.10',open:[8554]},{ip:'192.168.0.11',service:'SSDP · Generic',serviceTypes:['urn:onvif-org:device:NetworkVideoTransmitter:1']},{ip:'192.168.0.12',refused:[8000]},{ip:'192.168.0.13',self:true,open:[554]}]);
 A(u.detail('cameras').includes('有摄像头线索 3 台'));
 u.change({target:{matches:s=>s==='[data-device-filter]',value:'camera'}});
 const h=u.detail('cameras');
 for(const source of ['TCP 8000 开放','RTSP 常用端口开放','设备广播有摄像头线索'])A(h.includes(source));
 A(!h.includes('192.168.0.12'));A(!h.includes('192.168.0.13'));
});
console.log(`BUGFIX164_TESTS_OK ${n}/${n}`);
