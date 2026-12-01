(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./core.js'):root.WifiCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiRoaming=api;})(typeof globalThis!=='undefined'?globalThis:this,function(C){
'use strict';const I18N=typeof WifiI18n!=='undefined'?WifiI18n:require('./i18n.js'),T=I18N.t;
function validTarget(s){if(typeof s!=='string'||!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s))return false;const p=s.split('.').map(Number);return p.every(x=>x<=255)&&p[0]>0&&p[0]!==127&&p[0]<224&&p[3]!==255;}
function create(e){const s={id:e.id,target:e.target,interval:e.interval,wallTime:e.wallTime,demo:!!e.demo,running:true,duration:0,samples:[],probes:[],events:[],last:null,gap:null,lastT:-1,reason:''};if(e.sample)addSample(s,e.sample);return s;}
function event(s,e){s.events.push(e);if(s.events.length>2400)s.events.shift();}
function addSample(s,n){
 if(!s.running||!Number.isFinite(n.t)||n.t<0||n.t<=s.lastT||n.t>601000)return;
 const sample={t:n.t,connected:!!n.connected,bssid:n.connected&&C.validMac(n.bssid)?n.bssid.toLowerCase():'',ssid:n.connected?String(n.ssid||''):'',frequency:n.frequency,rssi:n.connected&&C.validRssi(n.rssi)?n.rssi:null,linkSpeed:n.linkSpeed,mld:n.connected&&C.validMac(n.mld)?n.mld.toLowerCase():''};
 s.samples.push(sample);if(s.samples.length>2401)s.samples.shift();s.lastT=n.t;s.duration=Math.max(s.duration,n.t);
 const identifiable=sample.connected&&sample.bssid&&sample.ssid;
 if(!identifiable){if(s.gap===null){s.gap=n.t;event(s,{kind:sample.connected?'identity':'disconnect',t:n.t,label:sample.connected?T('roam.bssidUnreadable'):T('roam.disconnected')});}return;}
 if(s.last){
   const changed=sample.bssid!==s.last.bssid||sample.ssid!==s.last.ssid;
   if(changed){const sameSsid=sample.ssid===s.last.ssid,sameMld=sample.mld&&sample.mld===s.last.mld;
     event(s,{kind:!sameSsid?'network':sameMld?'mlo':'roam',t:n.t,label:!sameSsid?T('roam.otherNetwork'):sameMld?T('roam.mloChange'):T('roam.sameName'),from:s.last.bssid,to:sample.bssid,fromSsid:s.last.ssid,toSsid:sample.ssid,fromRssi:s.last.rssi,toRssi:sample.rssi,fromFrequency:s.last.frequency,toFrequency:sample.frequency,windowMs:n.t-s.last.t,gapMs:s.gap===null?null:n.t-s.gap});
   }else if(s.gap!==null)event(s,{kind:'reconnect',t:n.t,label:T('roam.reconnected'),to:sample.bssid,gapMs:n.t-s.gap});
 }
 s.gap=null;s.last=sample;
}
function addProbe(s,p){
 if(!s.running||!Number.isFinite(p.t)||p.t<0||p.t>601000||!Number.isFinite(p.end)||p.end<p.t||p.end>602000||s.probes.some(x=>x.t===p.t)||!['ok','timeout','no_wifi','error'].includes(p.status))return;
 if(p.status==='ok'&&(!p.sent||!Number.isFinite(p.rtt)||p.rtt<0))return;
 s.probes.push({t:p.t,end:p.end,status:p.status,sent:!!p.sent,rtt:p.status==='ok'?p.rtt:null,detail:String(p.detail||'').slice(0,160)});if(s.probes.length>601)s.probes.shift();s.duration=Math.max(s.duration,p.end);
}
function accept(s,e){if(!s||e.id!==s.id)return s;if(e.type==='sample')addSample(s,e);if(e.type==='probe')addProbe(s,e);if(e.type==='stop'){s.running=false;s.reason=e.reason||T('common.stopped');s.duration=Math.max(s.duration,e.t||0);}return s;}
function restore(saved){
 if(!saved||typeof saved.id!=='string'||!validTarget(saved.target)||![1000,2000,5000].includes(saved.interval)||!Number.isFinite(saved.wallTime)||!Array.isArray(saved.samples)||saved.samples.length>2401||!Array.isArray(saved.probes)||saved.probes.length>601)return null;
 const s=create(saved);for(const n of saved.samples)if(n&&typeof n==='object')addSample(s,n);for(const p of saved.probes)if(p&&typeof p==='object')addProbe(s,p);
 s.running=false;s.reason=T('roam.lastResult');return s;
}
function summary(s){
 const samples=s?.samples||[],probes=s?.probes||[],events=s?.events||[],sent=probes.filter(p=>p.sent).length,ok=probes.filter(p=>p.status==='ok'),timeouts=probes.filter(p=>p.sent&&p.status==='timeout').length,errors=probes.filter(p=>p.status==='error').length,unanswered=probes.filter(p=>p.sent&&p.status!=='ok').length;
 let run=0,maxRun=0;for(const p of probes){if(p.status==='ok')run=0;else{run++;maxRun=Math.max(maxRun,run);}}
 const signals=samples.map(p=>p.rssi).filter(Number.isFinite),sum=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
 return {sent,received:ok.length,timeouts,errors,skipped:probes.filter(p=>p.status==='no_wifi').length,unanswered,loss:sent?100*unanswered/sent:null,avgRtt:sum(ok.map(p=>p.rtt)),maxRtt:ok.length?Math.max(...ok.map(p=>p.rtt)):null,avgRssi:sum(signals),maxRun,roams:events.filter(e=>e.kind==='roam').length,networkChanges:events.filter(e=>e.kind==='network').length,mloChanges:events.filter(e=>e.kind==='mlo').length,disconnects:events.filter(e=>e.kind==='disconnect').length};
}
function nearby(s,e){const p=s.probes.filter(p=>p.t>=e.t-2000&&p.t<=e.t+2000);return {attempts:p.length,failed:p.filter(x=>x.status!=='ok').length,pending:s.running&&s.duration<e.t+2000};}
function seconds(t){return T('roam.seconds',{value:(Math.max(0,t)/1000).toFixed(1)});}
function report(s){if(!s)return '';const m=summary(s),val=(v,unit='')=>v===null?T('common.notAvailable'):Number(v.toFixed(1))+unit;
 const text=[T('roam.reportTitle',{value:s.demo?T('roam.reportSample'):''}),T('roam.reportStart',{value:I18N.dateTime(s.wallTime)}),T('roam.reportTarget',{target:s.target,interval:s.interval}),T('roam.reportState',{value:s.running?T('common.testing'):s.reason,seconds:seconds(s.duration)}),T('roam.reportCounts',{roams:m.roams,networkChanges:m.networkChanges,mloChanges:m.mloChanges,disconnects:m.disconnects}),T('roam.reportProbes',{sent:m.sent,received:m.received,unanswered:m.unanswered,val:val(m.loss,'%'),skipped:m.skipped,errors:m.errors}),T('roam.reportRtt',{val:val(m.avgRtt,' ms'),val2:val(m.maxRtt,' ms'),val3:val(m.avgRssi,' dBm')}),
 T('roam.reportBasis'),
 T('roam.reportEvents'),...s.events.slice(-200).map(e=>`${seconds(e.t)} ${e.label} ${e.from||''} → ${e.to||''}${e.from?T('roam.reportEventDetail',{fromSsid:e.fromSsid,toSsid:e.toSsid,fromRssi:e.fromRssi??'—',toRssi:e.toRssi??'—',channel:C.channel(e.fromFrequency)??'—',channel2:C.channel(e.toFrequency)??'—'}):''}${e.windowMs?T('roam.reportWindow',{windowMs:e.windowMs}):''}${e.gapMs!==null&&e.gapMs!==undefined?T('roam.reportGap',{gapMs:e.gapMs}):''}`),
 T('roam.reportProbeList'),...s.probes.map(p=>T('roam.reportProbeRow',{seconds:seconds(p.t),value:{ok:T('common.replied'),timeout:T('common.timeout'),no_wifi:T('roam.noWifiSkipped'),error:T('common.probeError')}[p.status],value2:p.sent?T('common.yes'):T('common.no'),value3:p.rtt===null?'—':p.rtt+' ms',detail:p.detail}))].join('\n');
 return text.length<=98000?text:T('roam.reportTruncated',{slice:text.slice(0,text.lastIndexOf('\n',98000))});
}
return {validTarget,create,accept,addSample,addProbe,restore,summary,nearby,seconds,report};
});
