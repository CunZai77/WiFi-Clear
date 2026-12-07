// Apply Windows-only behavior to the Android views copied by build.cjs.
'use strict';

function adapt(files) {
 function edit(name, changes) {
  let source=files.get(name).toString('utf8');
  for(const [before,after] of changes){
   if(!(typeof before==='string'?source.includes(before):before.test(source)))
    throw new Error('Cannot apply Windows adaptation to '+name+': '+before);
   source=source.replace(before,()=>after);
  }
  files.set(name,Buffer.from(source));
 }
 edit('fieldwork-ui.js',[
  ["${input('server',T('field.iperfServer'))}","${input('web',T('win.health.httpsOptional'),'url')}${input('server',T('win.accept.iperfOptional'))}"],
  ["lan:true,lanServer:","url:validateURL(v.web),lanServer:"],
  ["parameters:{...cfg}","parameters:{...cfg,url:undefined}"],
  ["T('field.physicalWifi')","T('win.health.route')"],
 ]);
 edit('suite-ui.js',[
  ["ports:'1-1024'","ports:''"],
  ["dns:'www.baidu.com',url:'https://www.baidu.com'","dns:'',url:'',mb:'8'"],
  ["speedMode:'iperf'","speedMode:'https'"],
  ["download:'',upload:''","download:'https://speed.cloudflare.com/__down?bytes=8388608',upload:''"],
  ["case 'publicip':return input('target',T('suite.ipInput'));","case 'publicip':return '';"],
  ["input('ports',T('suite.portRange'))","input('ports',T('win.ports.list'))"],
  ["case 'speedtest':return", "case 'speedtest':if(v.speedMode==='https')return speedMode()+input('download',T('video.downloadUrl'),'url')+input('mb',T('video.readLimit'),'number');return speedMode()+"],
  ["${input('streams',T('suite.streams'),'number')}",""],
  ["function form(){", "const speedMode=()=>select('speedMode',T('win.speed.method'),[['iperf','iPerf3'],['https',T('win.speed.https')]]);\nfunction form(){"],
  ["input('dns',T('suite.dnsDomain'))+input('url',T('suite.httpsUrl'),'url')","input('dns',T('win.health.dnsOptional'))+input('url',T('win.health.httpsOptional'),'url')"],
  ["if(selected==='speedtest')return speedOutput(job);","if(selected==='speedtest'&&job.kind!=='download')return speedOutput(job);"],
  ["const rows=job.rows,dropped", "if(job.kind==='download'){const r=job.rows.at(-1);const detail=r?.redirectRefused?T('win.https.redirect'):r?.nativeCode?T(r.status==='partial'?'win.speed.partial':'win.speed.error',{code:r.nativeCode}):r?.capped?T('video.capped'):'';return pairs([[T('suite.status'),job.running?T('suite.running'):job.reason],[T('suite.download'),num(r?.mbps,' Mbps')],['Bytes',r?.bytes],['HTTP',r?.code||'—'],[T('common.source'),r?.source],[T('common.notes'),detail]]);}\n if(job.kind==='ipquery'){const r=job.rows.at(-1);return pairs([[T('suite.status'),job.running?T('suite.running'):job.reason],[T('suite.publicExit'),r?.ip],[T('common.source'),'ipify'],[T('common.notes'),r?.nativeCode?T('win.speed.error',{code:r.nativeCode}):'']]);}\n const rows=job.rows,dropped"],
  [/^ const speed=stage=>.*\n let lane=.*\n/m,""],
  [/^ section\(T\('health.speedLan'\).*\n/m,""],
  ["line(T('health.wifiEncryption'),encrypted)+line(T('health.rogueWifi'),T('health.notChecked'))+line(T('health.arp'),T('health.notChecked'))+line(T('health.dnsHijack'),T('health.notChecked'))","line(T('health.wifiEncryption'),encrypted)"],
  ["T('health.securityNote')","T('win.health.encryption')"],
  ["T('health.intro')","T('win.health.route')"],
  ["${T('health.webNote',{e:e(web?.detail||'')})}","${e([dns?.detail,web?.redirectRefused?T('win.https.redirect'):web?.nativeCode?T('win.speed.error',{code:web.nativeCode}):''].filter(Boolean).join(' · '))}"],
  ["T('suite.ipwhoNote')","T('win.public.note')"],
  ["id==='ping'&&job?T('health.retest'):T('common.startTest')","id==='publicip'?T('win.public.action'):id==='ping'&&job?T('health.retest'):T('common.startTest')"],
  ["T('suite.iperfNote')","v.speedMode==='https'?T('win.speed.httpsNote'):T('win.speed.iperf')"],
  ["if(selected==='speedtest'){\n  const rate", "if(selected==='speedtest'&&v.speedMode==='https')return idle(T('win.speed.https'),[]);\n if(selected==='speedtest'){\n  const rate"],
  ["figs:[[e([r.country,r.city].filter(Boolean).join(' / ')||'—'),T('suite.countryCity')],[e(r.connection?.isp||'—'),T('suite.provider')]]","figs:[[T('win.public.provider'),T('common.source')]]"],
  ["if(r)return C.console({label:e(T('suite.publicExit'))","if(r?.ip)return C.console({label:e(T('suite.publicExit'))"],
  ["if(selected==='publicip')return {kind:'ipquery',target};if(selected==='speedtest'){","if(selected==='publicip')return {kind:'ipquery',target:''};if(selected==='speedtest'&&v.speedMode==='https'){const mb=S.integer(v.mb,1,64,'MiB');const url=windowsHttps(v.download);return {kind:'download',url:url==='https://speed.cloudflare.com/__down'?url+'?bytes='+mb*1048576:url,mb};}if(selected==='speedtest'){"],
  ["parameters:{...v},result,job","parameters:{...v,url:undefined,download:undefined},result,job"],
  ["streams:S.integer(v.streams,1,30,T('suite.parallel'))","streams:1"],
  ["target=S.host(target||c.gateway||'');","target=S.host(selected==='ports'?target:target||c.gateway||'');"],
  [/let l=\{\};try\{l=JSON\.parse.*?lanPort:l\.port\|\|5201\};(?=\})/,"return {kind:'health',target,dns:v.dns.trim()?S.host(v.dns):'',url:v.url.trim()?windowsHttps(v.url):''};"],
  ["function cfg(){","function windowsHttps(value){const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||url.hash)throw Error(T('field.httpsNoAccount'));return url.href;}\nfunction cfg(){"],
  ["if(selected==='ports')S.ports(v.ports);if(selected==='publicip'&&v.target&&S.ipType(v.target)!==T('ipclass.public')){result={type:S.ipType(v.target)};job={running:false,target:v.target,rows:[{stage:'local-type',status:result.type}],reason:T('suite.localClassified')};}else if(env.demo())","if(selected==='ports'){const ports=v.ports.split(',').map(p=>p.trim());if(ports.length>8||new Set(ports.map(Number)).size!==ports.length||ports.some(p=>!/^[0-9]{1,5}$/.test(p)||Number(p)<1||Number(p)>65535))throw Error(T('win.ports.invalid'));}if(env.demo())"],
  ["evt.target.dataset.suiteInput==='mode'","evt.target.dataset.suiteInput==='speedMode'){job=null;result=null;}if(evt.target.dataset.suiteInput==='mode'"],
  ["v.unit=v.mode==='time'?'TB':'days';}env.render();return true;}","v.unit=v.mode==='time'?'TB':'days';}if(evt.target.tagName==='SELECT')env.render();return true;}"],
 ]);
 edit('video-tools.js',[
  ["function deviceCards(){","function serviceResults(){if(!task?.serviceBrowse)return '';const s=task.serviceBrowse;return '<section class=\"card\"><h3>'+e(T('win.services.results'))+'</h3>'+(!s.interfaceIndex?'<p>'+e(T('win.services.noLink'))+'</p>':'<p>'+e(T('win.device.cachedInterface',{index:s.interfaceIndex}))+'</p>')+(s.services.length?list(s.services.map(item=>[item.protocol,[item.label,item.address].filter(Boolean).join(' · ')])):'<p>'+e(T('win.services.empty'))+'</p>')+['mdns','ssdp'].filter(k=>s[k+'Code']).map(k=>'<p>'+e(T('win.services.status',{protocol:k==='mdns'?'mDNS':'SSDP',code:s[k+'Code']}))+'</p>').join('')+'</section>';}\nfunction deviceCards(){"],
  ["<div class=\"device-results\">${deviceCards()}</div>","<div class=\"device-results\">${deviceCards()}</div>${serviceResults()}"],
  ["${btn('discover',T('video.startFind'),busy())}","${btn('discover',T('video.startFind'),busy())}${btn('browse-local-services',T('win.services.browse'),busy())}"],
  ["<p>${T('video.discoveryNote')}</p>","<p>${T('video.discoveryNote')}</p><p class=\"pro-caption\">${T('win.services.scope')}</p>"],
  ["'ar','discover','speedtest','aptest'","'ar','discover','browse-local-services','speedtest','aptest'"],
  ["case 'discover':case 'speedtest':","case 'discover':case 'browse-local-services':case 'speedtest':"],
  ["const kind=action==='discover'?selected:'speedtest';","const kind=action==='speedtest'?'speedtest':selected;"],
  ["url:v.url,mb:Number(v.mb)","url:v.url,mb:Number(v.mb),services:action==='browse-local-services'"],
  ["const ports=row.open||[];","if(/(?:^|[^a-z])(hikvision|dahua|axis communications)(?:$|[^a-z])/i.test(row.vendor||''))clues.push(T('win.device.vendorClue'));\n const ports=row.open||[];"],
  [/ <p>\$\{r.ssdp\?.*?\n/," <p>${e(T('win.device.cachedInterface',{index:r.interfaceIndex??'—'}))}${r.vendor?' · '+e(r.vendor):''}</p>\n"],
  [/ <div class="pro-actions"><button class="secondary" data-device-action=.*?<\/div><\/article>/," </article>"],
  [/<option value="services" .*?<\/option>/,""],
  ["T('video.respondingDevice')","T('win.device.cached')"],
  ["if(evt.stage==='progress')task.checked=evt.checked;else{","if(Array.isArray(evt.services))task.serviceBrowse=evt;else if(Array.isArray(evt.neighbors))rows=evt.neighbors;else if(evt.stage==='progress')task.checked=evt.checked;else{"],
  ["connection:c,results:discoveryResults()","connection:c,services:task?.serviceBrowse,results:discoveryResults()"],
  ["T('video.findStatus',{e:e(task.reason||T('video.finding')),length:rows.filter(x=>x.alive).length,checked:task.checked||0,total:task.total,value:task.demo?` ${T('common.sampleSuffix')}`:''})","T('win.device.count',{count:rows.length,status:task.reason||T('common.testing')})"],
  ["label:e(T('suite.consoleTarget',{target:task.target||'—'})),value:String(id==='cameras'?clues:alive.length)","label:e(T('win.device.cached')),value:String(id==='cameras'?clues:alive.length)"],
  ["figs:[[e((task.checked||0)+' / '+(task.total||'—')),T('video.checkedTotal')],id==='cameras'?[String(alive.length),T('video.devicesFound')]:null]","figs:id==='cameras'?[[String(alive.length),T('video.devicesFound')]]:[]"],
  [/\balive\b/g,"observed"],
 ]);
}

module.exports=adapt;
