/* WiFi Clear for Windows: a mock of the Windows shell for the browser preview and the reference screenshots.
   Loaded only by preview.html; index.html (what the shell opens) loads bridge-webview2.js instead.
   Every network name, MAC address and host name below is made up. All BSSIDs are locally administered addresses
   (second-lowest bit of the first byte set), so none can belong to a real access point.
   Query parameters:
    state=ok|loading|noadapter|radiooff|denied|disconnected|cached|empty|error   (default ok)
    signal=good|fair|weak   theme=light|dark   lang=zh-CN|zh-TW|en|ja|ko|tr|ru|de
    page=overview|channels|networks|professional|roaming|learn   band=2.4|5|6   filter=all|2.4|5|6   q=<search>   sort=signal|name|channel
    tool=<tool id>  run=1 (simulate a result)   history=1 (seed tool history)
    sheet=details|settings|export|help   bssid=<BSSID> (details)   click=<CSS selector>   noside=1 (no docked details) */
(function(){
 'use strict';
 var q=new URLSearchParams(location.search);
 var mode=q.get('state')||'ok',signal=q.get('signal')||'good',theme=q.get('theme'),lang=q.get('lang');
 try{
  if(theme==='light'||theme==='dark')localStorage.setItem('theme',theme);
  if(lang&&/^(system|zh-CN|zh-TW|en|ja|ko|tr|ru|de)$/.test(lang))localStorage.setItem('language',lang);
  ['tool-history-v1','tool-recent-v1','suite-v1','professional-v1','roam-last'].forEach(function(k){localStorage.removeItem(k);});
  if(q.get('history')==='1'){
   var t0=Date.now()-3600e3;
   localStorage.setItem('tool-recent-v1',JSON.stringify([{tool:'ping',time:t0+3000e3},{tool:'subnet',time:t0+2000e3},{tool:'health',time:t0+1000e3}]));
   localStorage.setItem('tool-history-v1',JSON.stringify([
    {id:'h1',tool:'health',time:t0+1000e3,payload:{tool:'health',parameters:{target:'192.168.50.1'}}},
    {id:'h2',tool:'subnet',time:t0+2000e3,payload:{tool:'subnet',parameters:{ip:'192.168.50.100',mask:'24'}}},
    {id:'h3',tool:'ping',time:t0+3000e3,payload:{tool:'ping',parameters:{target:'192.168.50.1'}}}]));
  }
 }catch(e){}
 var zh=/^zh/.test(lang||navigator.language||'');
 // A private clock so the overview sparkline has a minute of history on first paint.
 var realNow=Date.now.bind(Date),offset=0;Date.now=function(){return realNow()+offset;};
 var rssi={good:-52,fair:-66,weak:-84}[signal]||-52;
 var home={ssid:'Studio-5G',bssid:'02:5a:3c:10:7e:30',frequency:5180,width:80,center0:5210,center1:0,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6};
 var nets=[
  home,
  {ssid:'Studio-2.4G',bssid:'02:5a:3c:10:7e:2f',rssi:-57,frequency:2412,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'Studio-6G',bssid:'02:5a:3c:10:7e:31',rssi:-66,frequency:6135,width:160,center0:6185,center1:6185,capabilities:'[RSN-SAE-GCMP-256][ESS]',standard:8},
  {ssid:'Lab_Mesh',bssid:'0a:41:9d:22:05:11',rssi:-61,frequency:2437,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:4},
  {ssid:'Lab_Mesh',bssid:'0a:41:9d:22:05:12',rssi:-74,frequency:5745,width:80,center0:5775,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'三楼会议室',bssid:'12:7c:e0:4b:31:9a',rssi:-69,frequency:2437,width:40,center0:2447,capabilities:'[WPA-PSK-TKIP][WPA2-PSK-CCMP][ESS]',standard:4},
  {ssid:'Atelier-Upstairs-Meeting-Room-5G',bssid:'1a:03:6f:5e:22:01',rssi:-72,frequency:5180,width:20,capabilities:'[RSN-SAE-CCMP][ESS]',standard:6},
  {ssid:'Guest-Lounge',bssid:'1e:88:20:aa:09:40',rssi:-77,frequency:2462,width:20,capabilities:'[ESS]',standard:4},
  {ssid:'Workshop-5G',bssid:'22:6d:2f:31:0b:88',rssi:-79,frequency:5200,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:5},
  {ssid:'Printer-Direct-7A',bssid:'26:8f:ca:7a:00:12',rssi:-82,frequency:2462,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:4},
  {ssid:'Orchard-House',bssid:'2a:64:4a:9c:1e:05',rssi:-84,frequency:5785,width:40,center0:5795,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'',bssid:'2e:64:4a:9c:1e:06',rssi:-80,frequency:5785,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'North-Wing',bssid:'32:24:7f:b3:29:10',rssi:-78,frequency:5260,width:80,center0:5290,capabilities:'[RSN-SAE-CCMP][ESS]',standard:6}
 ];
 function identity(n){
  var hex=String(n.bssid||'').replace(/:/g,'').toUpperCase(),first=parseInt(hex.slice(0,2),16);
  return Object.assign({oui:hex.slice(0,6).replace(/(..)(?=.)/g,'$1-'),addressKind:first&1?'multicast':first&2?'local':'global'},n);
 }
 var tick=0,scanState='idle';
 function jitter(base,i){return base+[0,-1,1,-2,0,1,-1,2,0,-3,1,0][(tick+i)%12];}
 var MSG={
  cached:zh?'这次扫描没有完成，列表是 Windows 缓存的上次结果，已标出时间。':'This scan did not finish; the list is the result Windows kept from the last scan, marked with its age.',
  error:zh?'读取 WLAN 状态失败（WlanQueryInterface 返回 0x5）。稍后再刷新。':'Could not read the WLAN status (WlanQueryInterface returned 0x5). Refresh again later.'
 };
 function snapshot(){
  tick++;
  var adapter={present:true,name:'WLAN',description:'Wi-Fi 6E 160MHz Adapter',state:'connected'};
  var base={platform:'windows',adapter:adapter,permission:true,locationEnabled:true,wifiEnabled:true,scanState:scanState,message:'',sampleTime:Date.now()};
  var connected=mode!=='disconnected'&&mode!=='empty'&&mode!=='radiooff'&&mode!=='noadapter'&&mode!=='error';
  var list=nets.map(function(n,i){var r=n===home?rssi:n.rssi;return Object.assign(identity(n),{rssi:jitter(r,i),ageMs:3000+i*600,center0:n.center0||n.frequency,center1:n.center1||0});});
  if(mode==='cached'){base.scanState='failed';base.message=MSG.cached;list.forEach(function(n,i){n.ageMs=i<5?40000+i*9000:160000+i*20000;});}
  if(mode==='noadapter'){adapter={present:false};base.adapter=adapter;base.wifiEnabled=false;list=[];}
  if(mode==='radiooff'){adapter.state='radio-off';base.wifiEnabled=false;list=[];}
  if(mode==='denied'){base.permission=false;list=[];}
  if(mode==='empty')list=[];
  if(mode==='error'){base.scanState='failed';base.message=MSG.error;list=[];}
  var c={connected:connected};
  if(connected&&mode==='denied')Object.assign(c,{validated:true,ip:'192.168.50.23',gateway:'192.168.50.1',dns:['192.168.50.1']});
  else if(connected){var r=jitter(rssi,0);Object.assign(c,{ssid:home.ssid,bssid:home.bssid,rssi:r,frequency:home.frequency,linkSpeed:1201,rxSpeed:1201,txSpeed:960,standard:6,validated:true,ip:'192.168.50.23',gateway:'192.168.50.1',dns:['192.168.50.1'],
   phy:'802.11ax',auth:'WPA2-Personal',cipher:'CCMP',channel:36,oui:'02-5A-3C',addressKind:'local',deviceModel:'Wi-Fi 6E 160MHz Adapter'});list[0].rssi=r;}
  base.networks=list;base.connection=c;return base;
 }
 function publish(){if(window.onNativeData)window.onNativeData(snapshot());}
 var timer=null;
 var api={
  platform:'windows',
  isSystemDark:function(){return theme?theme==='dark':!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);},
  systemLanguages:function(){return q.get('syslang')||(navigator.languages||[navigator.language]).join(',');},
  applyAppearance:function(){},applyLanguage:function(){},minimize:function(){},
  refresh:function(){
   if(mode==='loading')return;
   for(var i=0;i<24;i++){offset+=2600;publish();}
   if(mode==='error'&&window.onNativeError)window.onNativeError(MSG.error);
   if(!timer&&!q.get('still'))timer=setInterval(publish,3000);
  },
  scan:function(){if(mode==='loading'||mode==='noadapter'||mode==='radiooff')return;scanState='scanning';publish();setTimeout(function(){scanState='idle';publish();},1500);},
  requestPermissions:function(){},openSettings:function(){},
  share:function(text){console.log('[mock] share\n'+text);},copyText:function(){},
  lookupMac:function(v){setTimeout(function(){if(window.onMacResult)window.onMacResult({input:v,found:false});},0);}
 };
 window.Android=typeof Proxy==='function'?new Proxy(api,{get:function(t,k){return k in t?t[k]:function(){console.log('[mock] Android.'+String(k));};}}):api;

 var page=q.get('page'),band=q.get('band'),filter=q.get('filter'),search=q.get('q'),sort=q.get('sort'),tool=q.get('tool'),run=q.get('run')==='1',sheet=q.get('sheet');
 document.addEventListener('DOMContentLoaded',function(){
  setTimeout(function(){
   if(page&&page!=='overview'){var b=document.querySelector('.sidebar nav [data-page="'+page+'"]');if(!b){var p=document.querySelector('.sidebar nav [data-page="professional"]');if(p)p.click();b=document.querySelector('#content [data-page="'+page+'"]');}if(b)b.click();}
   if(band){var x=document.querySelector('[data-band="'+band+'"]');if(x)x.click();}
   if(filter){var f=document.querySelector('[data-filter="'+filter+'"]');if(f)f.click();}
   if(sort){var s0=document.querySelector('#sort');if(s0){s0.value=sort;s0.dispatchEvent(new Event('change',{bubbles:true}));}}
   if(search){var s=document.querySelector('#search');if(s){s.value=search;s.dispatchEvent(new Event('input',{bubbles:true}));}}
   if(tool){var t=document.querySelector('[data-pro-tool="'+tool+'"]');if(t)t.click();else{var r=document.querySelector('[data-pro-action="'+tool+'"],[data-pro-recent="'+tool+'"]');if(r)r.click();}if(run)setTimeout(function(){simulate(tool);},60);}
   if(sheet==='details'){var want=q.get('bssid'),n=document.querySelector(want?'#content [data-network="'+want+'"]':'#content [data-network]');if(n)n.click();}
   if(sheet==='export'){var e=document.querySelector('[data-action="share"]');if(e)e.click();}
   if(sheet==='help'){var h=document.querySelector('#content [data-help]');if(h)h.click();}
   if(sheet==='settings'){var g=document.querySelector('[data-action="settings"]');if(g)g.click();}
   if(q.get('click'))setTimeout(function(){var c=document.querySelector(q.get('click'));if(c)c.click();},tool?450:0);
  },0);
 });
 // Simulated tool results, sent through the same events the shell sends.
 function simulate(id){
  var gw='192.168.50.1',suite=function(e){window.onSuiteEvent&&window.onSuiteEvent(e);},pro=function(e){window.onProEvent&&window.onProEvent(e);},click=function(sel){var el=document.querySelector(sel);if(el)el.click();};
  if(id==='ping'){var series=[3.4,2.9,3.1,4.6,3.0,2.8,3.3,5.9,3.2,null,3.6,3.1,2.9,3.8,7.4,3.5,3.0,3.2,4.1,3.3,2.9,3.4,3.1,3.6];suite({type:'start',id:'p',kind:'ping',target:gw,total:100});series.forEach(function(ms,i){suite(ms===null?{type:'row',id:'p',index:i+1,sent:true,status:'timeout',ip:gw,bytes:32}:{type:'row',id:'p',index:i+1,sent:true,status:'ok',ms:ms,ip:gw,bytes:32});});}
  else if(id==='health'){suite({type:'start',id:'h',kind:'health',target:gw});[3.2,2.9,4.1,3.5,3.0].forEach(function(ms,i){suite({type:'row',id:'h',stage:'gateway',index:i+1,sent:true,status:'ok',ms:ms,ip:gw});});suite({type:'row',id:'h',stage:'dns',status:'ok',ms:18});suite({type:'row',id:'h',stage:'web',status:'ok',ms:142});suite({type:'done',id:'h',completed:true,reason:zh?'体检完成':'Check finished'});}
  else if(id==='subnet'||id==='bridge'||id==='bandwidth'||id==='storage'||id==='focal')click('[data-pro-action="calculate"],#content .dock>button:last-child');
  else if(id==='speedtest'){suite({type:'start',id:'sp',kind:'speed',target:'192.168.50.10'});suite({type:'row',id:'sp',stage:'up',status:'ok',mbps:412.6});suite({type:'row',id:'sp',stage:'down',status:'ok',mbps:538.2});suite({type:'done',id:'sp',completed:true,reason:'OK'});}
  else if(id==='discovery'||id==='cameras'){pro({type:'start',id:'d',kind:id,target:'192.168.50.0/24',total:254});[['192.168.50.1','router.lan','HTTP 80 · SSH 22'],['192.168.50.20','studio-laptop.lan',''],['192.168.50.35','camera-hall.lan','RTSP 554'],['192.168.50.52','tablet-7f3a.lan',''],['192.168.50.60','nas.lan','SMB 445 · HTTP 5000']].forEach(function(r){pro({type:'row',id:'d',ip:r[0],alive:true,name:r[1],hostname:r[1],service:r[2],ports:r[2]?[r[2]]:[]});});pro({type:'row',id:'d',stage:'progress',checked:254});pro({type:'done',id:'d',reason:'OK'});}
  else if(id==='poe'){click('[data-suite-action="add-device"]');setTimeout(function(){click('[data-suite-action="run"]');},30);}
  else if(id==='trace'){pro({type:'start',id:'t',kind:'trace',target:'203.0.113.53',total:30});[[1,gw,'hop',2.1],[2,'100.64.0.1','hop',6.4],[3,null,'timeout',null],[4,'198.51.100.17','hop',11.8],[5,'203.0.113.53','reached',12.3]].forEach(function(r){pro({type:'row',id:'t',ttl:r[0],ip:r[1],status:r[2],ms:r[3]});});pro({type:'done',id:'t',reason:zh?'已到达目标':'Reached the target'});}
  else if(id==='ssh'){pro({type:'start',id:'s',kind:'ssh',target:gw,total:1});['Welcome to router.lan\r\n','admin@router:~# uptime\r\n',' 21:04:11 up 12 days,  3:41,  load average: 0.08, 0.05, 0.01\r\n','admin@router:~# '].forEach(function(t){pro({type:'row',id:'s',text:t});});}
  else if(id==='ports'){pro({type:'start',id:'pt',kind:'ports',target:gw,total:6});[[22,'open'],[53,'open'],[80,'open'],[443,'closed'],[445,'filtered'],[8080,'closed']].forEach(function(r){pro({type:'row',id:'pt',port:r[0],status:r[1],ms:r[1]==='open'?2.4:null});});pro({type:'done',id:'pt',reason:'OK'});}
 }
})();
