(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./core.js'):root.WifiCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiRoaming=api;})(typeof globalThis!=='undefined'?globalThis:this,function(C){
'use strict';
function validTarget(s){if(typeof s!=='string'||!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s))return false;const p=s.split('.').map(Number);return p.every(x=>x<=255)&&p[0]>0&&p[0]!==127&&p[0]<224&&p[3]!==255;}
function create(e){const s={id:e.id,target:e.target,interval:e.interval,wallTime:e.wallTime,demo:!!e.demo,running:true,duration:0,samples:[],probes:[],events:[],last:null,gap:null,lastT:-1,reason:''};if(e.sample)addSample(s,e.sample);return s;}
function event(s,e){s.events.push(e);if(s.events.length>2400)s.events.shift();}
function addSample(s,n){
 if(!s.running||!Number.isFinite(n.t)||n.t<0||n.t<=s.lastT||n.t>601000)return;
 const sample={t:n.t,connected:!!n.connected,bssid:n.connected&&C.validMac(n.bssid)?n.bssid.toLowerCase():'',ssid:n.connected?String(n.ssid||''):'',frequency:n.frequency,rssi:n.connected&&C.validRssi(n.rssi)?n.rssi:null,linkSpeed:n.linkSpeed,mld:n.connected&&C.validMac(n.mld)?n.mld.toLowerCase():''};
 s.samples.push(sample);if(s.samples.length>2401)s.samples.shift();s.lastT=n.t;s.duration=Math.max(s.duration,n.t);
 const identifiable=sample.connected&&sample.bssid&&sample.ssid;
 if(!identifiable){if(s.gap===null){s.gap=n.t;event(s,{kind:sample.connected?'identity':'disconnect',t:n.t,label:sample.connected?'热点标识暂不可读':'Wi-Fi 断开'});}return;}
 if(s.last){
   const changed=sample.bssid!==s.last.bssid||sample.ssid!==s.last.ssid;
   if(changed){const sameSsid=sample.ssid===s.last.ssid,sameMld=sample.mld&&sample.mld===s.last.mld;
     event(s,{kind:!sameSsid?'network':sameMld?'mlo':'roam',t:n.t,label:!sameSsid?'切换到其他网络':sameMld?'同一 MLD 的链路变化':'同名热点切换（漫游候选）',from:s.last.bssid,to:sample.bssid,fromSsid:s.last.ssid,toSsid:sample.ssid,fromRssi:s.last.rssi,toRssi:sample.rssi,fromFrequency:s.last.frequency,toFrequency:sample.frequency,windowMs:n.t-s.last.t,gapMs:s.gap===null?null:n.t-s.gap});
   }else if(s.gap!==null)event(s,{kind:'reconnect',t:n.t,label:'重新连接原热点',to:sample.bssid,gapMs:n.t-s.gap});
 }
 s.gap=null;s.last=sample;
}
function addProbe(s,p){
 if(!s.running||!Number.isFinite(p.t)||p.t<0||p.t>601000||!Number.isFinite(p.end)||p.end<p.t||p.end>602000||s.probes.some(x=>x.t===p.t)||!['ok','timeout','no_wifi','error'].includes(p.status))return;
 if(p.status==='ok'&&(!p.sent||!Number.isFinite(p.rtt)||p.rtt<0))return;
 s.probes.push({t:p.t,end:p.end,status:p.status,sent:!!p.sent,rtt:p.status==='ok'?p.rtt:null,detail:String(p.detail||'').slice(0,160)});if(s.probes.length>601)s.probes.shift();s.duration=Math.max(s.duration,p.end);
}
function accept(s,e){if(!s||e.id!==s.id)return s;if(e.type==='sample')addSample(s,e);if(e.type==='probe')addProbe(s,e);if(e.type==='stop'){s.running=false;s.reason=e.reason||'已停止';s.duration=Math.max(s.duration,e.t||0);}return s;}
function restore(saved){
 if(!saved||typeof saved.id!=='string'||!validTarget(saved.target)||![1000,2000,5000].includes(saved.interval)||!Number.isFinite(saved.wallTime)||!Array.isArray(saved.samples)||saved.samples.length>2401||!Array.isArray(saved.probes)||saved.probes.length>601)return null;
 const s=create(saved);for(const n of saved.samples)if(n&&typeof n==='object')addSample(s,n);for(const p of saved.probes)if(p&&typeof p==='object')addProbe(s,p);
 s.running=false;s.reason='上次测试结果';return s;
}
function summary(s){
 const samples=s?.samples||[],probes=s?.probes||[],events=s?.events||[],sent=probes.filter(p=>p.sent).length,ok=probes.filter(p=>p.status==='ok'),timeouts=probes.filter(p=>p.sent&&p.status==='timeout').length,errors=probes.filter(p=>p.status==='error').length,unanswered=probes.filter(p=>p.sent&&p.status!=='ok').length;
 let run=0,maxRun=0;for(const p of probes){if(p.status==='ok')run=0;else{run++;maxRun=Math.max(maxRun,run);}}
 const signals=samples.map(p=>p.rssi).filter(Number.isFinite),sum=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
 return {sent,received:ok.length,timeouts,errors,skipped:probes.filter(p=>p.status==='no_wifi').length,unanswered,loss:sent?100*unanswered/sent:null,avgRtt:sum(ok.map(p=>p.rtt)),maxRtt:ok.length?Math.max(...ok.map(p=>p.rtt)):null,avgRssi:sum(signals),maxRun,roams:events.filter(e=>e.kind==='roam').length,networkChanges:events.filter(e=>e.kind==='network').length,mloChanges:events.filter(e=>e.kind==='mlo').length,disconnects:events.filter(e=>e.kind==='disconnect').length};
}
function nearby(s,e){const p=s.probes.filter(p=>p.t>=e.t-2000&&p.t<=e.t+2000);return {attempts:p.length,failed:p.filter(x=>x.status!=='ok').length,pending:s.running&&s.duration<e.t+2000};}
function seconds(t){return (Math.max(0,t)/1000).toFixed(1)+' 秒';}
function report(s){if(!s)return '';const m=summary(s),val=(v,unit='')=>v===null?'未获取':Number(v.toFixed(1))+unit;
 const text=[`WiFi 明白 · 漫游测试${s.demo?'（示例数据，非实测）':''}`,`开始：${new Date(s.wallTime).toLocaleString('zh-CN')}`,`目标：${s.target}；ICMP 间隔 ${s.interval} ms；超时 800 ms；连接状态采样约 250 ms`,`状态：${s.running?'测试中':s.reason}；时长 ${seconds(s.duration)}`,`同名热点切换（候选）：${m.roams}；不同网络切换：${m.networkChanges}；同 MLD 链路变化：${m.mloChanges}；断开：${m.disconnects}`,`已发 ${m.sent}；回复 ${m.received}；未响应 ${m.unanswered}；未响应率 ${val(m.loss,'%')}；跳过 ${m.skipped}；探测错误 ${m.errors}`,`平均 RTT ${val(m.avgRtt,' ms')}；最大 RTT ${val(m.maxRtt,' ms')}；平均 RSSI ${val(m.avgRssi,' dBm')}`,
 '口径：BSSID 变化仅是漫游候选，不确认 802.11r。观察窗口不是协议切换耗时。Ping 未响应可能是禁用 ICMP、拥塞或链路问题，不证明漫游失败。断网跳过不算已发送丢包；探测只绑定 Wi-Fi。',
 '切换与连接事件（最多最近 200 条）：',...s.events.slice(-200).map(e=>`${seconds(e.t)} ${e.label} ${e.from||''} → ${e.to||''}${e.from?'; SSID '+e.fromSsid+' → '+e.toSsid+'；RSSI '+(e.fromRssi??'—')+' → '+(e.toRssi??'—')+' dBm；信道 '+(C.channel(e.fromFrequency)??'—')+' → '+(C.channel(e.toFrequency)??'—'):''}${e.windowMs?'；观察窗口 '+e.windowMs+' ms':''}${e.gapMs!==null&&e.gapMs!==undefined?'；不可用状态约 '+e.gapMs+' ms':''}`),
 'ICMP 逐次结果：',...s.probes.map(p=>`${seconds(p.t)} ${{ok:'已回复',timeout:'超时',no_wifi:'无 Wi-Fi，已跳过',error:'探测错误'}[p.status]} 已发=${p.sent?'是':'否'} RTT=${p.rtt===null?'—':p.rtt+' ms'} ${p.detail}`)].join('\n');
 return text.length<=98000?text:text.slice(0,text.lastIndexOf('\n',98000))+'\n详细记录达到分享长度上限，后续明细已省略；顶部汇总仍包含整次测试。';
}
return {validTarget,create,accept,addSample,addProbe,restore,summary,nearby,seconds,report};
});
