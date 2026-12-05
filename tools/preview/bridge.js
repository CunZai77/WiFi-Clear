/* Dev-only mock of the Android bridge for the browser preview. Never packaged into the APK.
   Query parameters: signal=good|fair|weak|none  theme=light|dark  page=overview|channels|networks|professional|roaming|learn
   band=2.4|5|6 (channels)  filter=all|2.4|5|6 and q=<search> (networks)  history=1 (seed tool history)
   click=<CSS selector> (press it after load)
   insets=<top>,<bottom> (window insets in CSS px with a mock status bar and gesture handle, e.g. 42,24 or 28,48)
   tool=<tool id> and run=1 (open a tool and simulate a result: ping, health, subnet, poe, trace, ssh, speedtest, discovery, cameras)  series=long (Ping: 24 probes, one timeout)
   sheet=details|settings|export|help  bssid=<BSSID> (details: open this network)
   vendors=1 (add a CPE whose prefix is in no registry, and a ZTE hotspot)  scan=refused (Android refuses every scan)
   lang=system|zh-CN|zh-TW|en|ja|ko|tr|ru|de (stored like the in-app language choice)
   syslang=<comma-separated BCP 47 tags> (the device language list; default: the browser's) */
(function(){
 'use strict';
 var q=new URLSearchParams(location.search);
 var signal=q.get('signal')||'good',theme=q.get('theme'),page=q.get('page'),band=q.get('band');
 if(theme==='light'||theme==='dark'){try{localStorage.setItem('theme',theme);}catch(e){}}
 var lang=q.get('lang'),syslang=q.get('syslang');
 if(lang&&/^(system|zh-CN|zh-TW|en|ja|ko|tr|ru|de)$/.test(lang)){try{localStorage.setItem('language',lang);}catch(e){}}
 var tool=q.get('tool'),run=q.get('run')==='1',filter=q.get('filter'),search=q.get('q'),sheet=q.get('sheet');
 // insets=<top>,<bottom> (CSS px): the window insets MainActivity passes on a phone, plus a mock status bar and gesture
 // handle (a three-button bar when the bottom inset is 40 px or more) drawn on top, as on the device.
 var insets=(q.get('insets')||'').split(',').map(Number);
 if(insets.length===2&&insets.every(function(n){return isFinite(n)&&n>=0;})){
  var root=document.documentElement;root.classList.add('native-insets');
  root.style.setProperty('--sys-top',insets[0]+'px');root.style.setProperty('--sys-bottom',insets[1]+'px');root.style.setProperty('--sys-left','0px');root.style.setProperty('--sys-right','0px');
  document.addEventListener('DOMContentLoaded',function(){
   var dark=root.dataset.theme==='dark',ink=dark?'#eef3ef':'#141c17',bar=document.createElement('div');
   bar.setAttribute('aria-hidden','true');bar.className='preview-mock-bars';
   bar.innerHTML=(insets[0]?'<div style="position:fixed;left:0;right:0;top:0;height:'+insets[0]+'px;z-index:1000;pointer-events:none;display:flex;align-items:center;justify-content:space-between;padding:0 22px;font:600 14px/1 system-ui,sans-serif;color:'+ink+'"><span>9:41</span><span style="display:flex;gap:5px;align-items:center"><i style="display:block;width:16px;height:10px;border-radius:2px;background:'+ink+';opacity:.85"></i><i style="display:block;width:22px;height:11px;border-radius:3px;border:1.5px solid '+ink+'"></i></span></div>':'')+
    (insets[1]?'<div style="position:fixed;left:0;right:0;bottom:0;height:'+insets[1]+'px;z-index:1000;pointer-events:none;display:flex;align-items:center;justify-content:'+(insets[1]>=40?'space-around':'center')+';color:'+ink+'">'+(insets[1]>=40?'<i style="width:14px;height:14px;border:2px solid;border-radius:2px;opacity:.7"></i><i style="width:16px;height:16px;border:2px solid;border-radius:50%;opacity:.7"></i><i style="width:0;height:0;border:8px solid transparent;border-right:12px solid;opacity:.7"></i>':'<i style="display:block;width:108px;height:4px;border-radius:2px;background:'+ink+';opacity:.55;margin-top:4px"></i>')+'</div>':'');
   document.body.appendChild(bar);
  });
 }
 // Tool history lives in localStorage; reset it per frame so each view is deterministic.
 try{
  ['tool-history-v1','tool-recent-v1','suite-v1','professional-v1'].forEach(function(k){localStorage.removeItem(k);});
  if(q.get('history')==='1'){
   var t0=Date.now()-3600e3;
   localStorage.setItem('tool-recent-v1',JSON.stringify([{tool:'ping',time:t0+3000e3},{tool:'subnet',time:t0+2000e3},{tool:'health',time:t0+1000e3}]));
   localStorage.setItem('tool-history-v1',JSON.stringify([
    {id:'h1',tool:'health',time:t0+1000e3,payload:{tool:'health',parameters:{target:'192.168.1.1'}}},
    {id:'h2',tool:'subnet',time:t0+2000e3,payload:{tool:'subnet',parameters:{ip:'192.168.1.100',mask:'24'}}},
    {id:'h3',tool:'ping',time:t0+3000e3,payload:{tool:'ping',parameters:{target:'192.168.1.1'}}}]));
  }
 }catch(e){}
 // Advance a private clock so the overview sparkline has a full minute of history on first paint.
 var realNow=Date.now.bind(Date),offset=0;Date.now=function(){return realNow()+offset;};
 var rssi={good:-54,fair:-66,weak:-84}[signal];
 var connected=signal!=='none';
 var home={ssid:'Home_5G',bssid:'a4:3e:51:12:7c:30',frequency:5180,width:80,center0:5210,center1:0,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS][WPS]',standard:6};
 var nets=[
  home,
  {ssid:'Home_2.4G',bssid:'a4:3e:51:12:7c:2f',rssi:-58,frequency:2412,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'TP-LINK_8F2A',bssid:'5c:63:bf:8f:2a:11',rssi:-61,frequency:2437,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:4},
  {ssid:'MERCURY_3C',bssid:'48:0e:ec:3c:01:9a',rssi:-70,frequency:2437,width:40,center0:2447,capabilities:'[WPA-PSK-TKIP][WPA2-PSK-CCMP][ESS]',standard:4},
  {ssid:'ChinaNet-5vQx',bssid:'c8:3a:35:5f:22:01',rssi:-73,frequency:5180,width:20,capabilities:'[RSN-SAE-CCMP][ESS]',standard:6},
  {ssid:'CMCC-Free',bssid:'1c:15:1f:aa:09:40',rssi:-77,frequency:2462,width:20,capabilities:'[ESS]',standard:4},
  {ssid:'Office-5G',bssid:'f4:6d:2f:31:0b:88',rssi:-79,frequency:5200,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:5},
  {ssid:'DIRECT-7A-HP',bssid:'fa:8f:ca:7a:00:12',rssi:-82,frequency:2462,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:4},
  {ssid:'Xiaomi_9C1E',bssid:'64:64:4a:9c:1e:05',rssi:-84,frequency:5745,width:40,center0:5755,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'',bssid:'7e:64:4a:9c:1e:06',rssi:-80,frequency:5785,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:6},
  {ssid:'HUAWEI-B3Z9',bssid:'e0:24:7f:b3:29:10',rssi:-78,frequency:5260,width:80,center0:5290,capabilities:'[RSN-SAE-CCMP][ESS]',standard:6},
  {ssid:'Home_6G',bssid:'a4:3e:51:12:7c:31',rssi:-67,frequency:6135,width:160,center0:6185,center1:6185,capabilities:'[RSN-SAE-GCMP-256][ESS]',standard:8}
 ];
 if(q.get('vendors')==='1')nets.push(
  {ssid:'CPE-DB38',bssid:'5c:a0:02:b0:db:38',rssi:-62,frequency:2437,width:20,capabilities:'[WPA2-PSK-CCMP][RSN-PSK-CCMP][ESS]',standard:4},
  {ssid:'ZTE_5G_A1B2',bssid:'00:15:eb:3a:1b:02',rssi:-71,frequency:5745,width:80,center0:5775,capabilities:'[RSN-PSK-CCMP][ESS]',standard:6});
 // The manufacturer fields RadioDetails.identity adds on the phone, looked up in the same oui.tsv (longest prefix first).
 // The phone sends Android's string resource scan_no_new (values/strings.xml); the preview shows the Chinese or English one.
 var SCAN_NO_NEW=/^zh/.test(lang||'')?(lang==='zh-TW'?'\u7cfb\u7d71\u9019\u6b21\u6c92\u6709\u56de\u50b3\u65b0\u7684\u6383\u63cf\u7d50\u679c\uff0c\u7e7c\u7e8c\u986f\u793a\u4e0a\u6b21\u7d50\u679c\u4e26\u6a19\u793a\u5b58\u5728\u6642\u9593\u3002':'\u7cfb\u7edf\u8fd9\u6b21\u6ca1\u6709\u8fd4\u56de\u65b0\u7684\u626b\u63cf\u7ed3\u679c\uff0c\u7ee7\u7eed\u663e\u793a\u4e0a\u6b21\u7ed3\u679c\u5e76\u6807\u6ce8\u5e74\u9f84\u3002'):'Android returned no new scan results this time; the last results stay on screen, marked with their age.';
 var vendorTable=null;
 function vendors(){
  if(vendorTable)return vendorTable;vendorTable={};
  try{String(window.__PREVIEW_OUI||'').split('\n').forEach(function(line){if(!line||line.charAt(0)==='#')return;var tab=line.lastIndexOf('\t');var name=line.slice(0,tab);line.slice(tab+1).split(' ').forEach(function(p){if(p)vendorTable[p]=name;});});}catch(e){}
  return vendorTable;
 }
 function identity(n){
  var hex=String(n.bssid||'').replace(/:/g,'').toUpperCase();if(!/^[0-9A-F]{12}$/.test(hex))return n;
  var first=parseInt(hex.slice(0,2),16),o={oui:hex.slice(0,6).replace(/(..)(?=.)/g,'$1-')};
  if(first&1)o.addressKind='multicast';else if(first&2)o.addressKind='local';
  else{o.addressKind='global';var t=vendors();[9,7,6].some(function(len){var name=t[hex.slice(0,len)];if(name){o.manufacturer=name;o.registry=len===6?'MA-L':len===7?'MA-M':'MA-S';o.registryPrefix=hex.slice(0,len);}return !!name;});}
  return Object.assign(o,n);
 }
 var tick=0,scanState='idle';
 function jitter(base,i){return base+[0,-1,1,-2,0,1,-1,2,0,-3,1,0][(tick+i)%12];}
 function snapshot(){
  tick++;
  var list=nets.map(function(n,i){var r=n===home?(connected?rssi:-56):n.rssi;var o=Object.assign(identity(n),{rssi:jitter(r,i),ageMs:4000+i*700,center0:n.center0||n.frequency,center1:n.center1||0});return o;});
  var c={connected:connected};
  if(connected){var r=jitter(rssi,0);Object.assign(c,{ssid:home.ssid,bssid:home.bssid,rssi:r,frequency:home.frequency,linkSpeed:866,rxSpeed:866,txSpeed:780,standard:6,validated:true,ip:'192.168.1.23',gateway:'192.168.1.1',dns:['192.168.1.1']});list[0].rssi=r;}
  return {permission:true,locationEnabled:true,wifiEnabled:true,scanState:scanState,message:'',sampleTime:Date.now(),networks:list,connection:c};
 }
 function publish(){if(window.onNativeData)window.onNativeData(snapshot());}
 var api={
  isSystemDark:function(){return theme?theme==='dark':!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);},
  applyAppearance:function(){},
  applyLanguage:function(){},
  systemLanguages:function(){return syslang||(navigator.languages&&navigator.languages.length?Array.prototype.join.call(navigator.languages,','):navigator.language||'');},
  refresh:function(){
   // Seed about 60 s of samples, then keep updating every 3 s like the app.
   for(var i=0;i<24;i++){offset+=2600;publish();}
   setInterval(publish,3000);
  },
  scan:function(){if(q.get('scan')==='refused'){publish();if(window.onNativeError)window.onNativeError(SCAN_NO_NEW);return;}scanState='scanning';publish();setTimeout(function(){scanState='idle';publish();},1500);},
  requestPermissions:function(){},openSettings:function(){},minimize:function(){},
  share:function(text){console.log('[preview] share\n'+text);}
 };
 // Everything else the app may call (professional tools, roaming, survey…) is a no-op here.
 window.Android=typeof Proxy==='function'?new Proxy(api,{get:function(t,k){return k in t?t[k]:function(){console.log('[preview] Android.'+String(k)+' is not available in the browser preview');};}}):api;
 document.addEventListener('DOMContentLoaded',function(){
  setTimeout(function(){
   if(page&&page!=='overview'){var b=document.querySelector('.sidebar nav [data-page="'+page+'"]');if(!b){var p=document.querySelector('.sidebar nav [data-page="professional"]');if(p)p.click();b=document.querySelector('#content [data-page="'+page+'"]');}if(b)b.click();}
   if(band){var x=document.querySelector('[data-band="'+band+'"]');if(x)x.click();}
   if(filter){var f=document.querySelector('[data-filter="'+filter+'"]');if(f)f.click();}
   if(search){var s=document.querySelector('#search');if(s){s.value=search;s.dispatchEvent(new Event('input',{bubbles:true}));}}
   if(tool){var b=document.querySelector('[data-pro-tool="'+tool+'"]');if(b)b.click();if(run)setTimeout(function(){simulate(tool);},50);}
   if(sheet==='details'){var want=q.get('bssid'),n=document.querySelector(want?'#content [data-network="'+want+'"]':'#content [data-network]');if(n)n.click();}
   if(sheet==='export'){var e=document.querySelector('[data-action="share"]');if(e)e.click();}
   if(sheet==='help'){var h=document.querySelector('#content [data-help]');if(h)h.click();}
   if(sheet==='settings'){var g=document.querySelector('.mobile-settings');if(g)g.click();}
   // click=<selector>: press one control after load (compare.html opens the speed-test picker this way).
   if(q.get('click')){var c=document.querySelector(q.get('click'));if(c)setTimeout(function(){c.click();},tool?120:0);}
  },0);
 });

 // Simulated tool results for the preview, using the same events the native side sends.
 function simulate(id){
  var gw='192.168.1.1',suite=function(e){window.onSuiteEvent&&window.onSuiteEvent(e);},pro=function(e){window.onProEvent&&window.onProEvent(e);},click=function(sel){var el=document.querySelector(sel);if(el)el.click();};
  if(id==='ping'){var series=q.get('series')==='long'?[3.4,2.9,3.1,4.6,3.0,2.8,3.3,5.9,3.2,null,3.6,3.1,2.9,3.8,7.4,3.5,3.0,3.2,4.1,3.3,2.9,3.4,3.1,3.6]:[3.1,2.8,null,4.2,3,2.7];suite({type:'start',id:'p',kind:'ping',target:gw,total:series.length>10?100:10});series.forEach(function(ms,i){suite(ms===null?{type:'row',id:'p',index:i+1,sent:true,status:'timeout',ip:gw,bytes:32}:{type:'row',id:'p',index:i+1,sent:true,status:'ok',ms:ms,ip:gw,bytes:32});});}
  else if(id==='health'){suite({type:'start',id:'h',kind:'health',target:gw});[3.2,2.9,4.1,3.5,3.0].forEach(function(ms,i){suite({type:'row',id:'h',stage:'gateway',index:i+1,sent:true,status:'ok',ms:ms,ip:gw});});suite({type:'row',id:'h',stage:'dns',status:'ok',ms:18});suite({type:'row',id:'h',stage:'web',status:'ok',ms:142});suite({type:'done',id:'h',completed:true,reason:'体检完成'});}
  else if(id==='subnet')click('[data-pro-action="calculate"]');
  else if(id==='speedtest'){suite({type:'start',id:'sp',kind:'speed',target:'192.168.1.10'});suite({type:'row',id:'sp',stage:'up',status:'ok',mbps:412.6});suite({type:'row',id:'sp',stage:'down',status:'ok',mbps:538.2});suite({type:'done',id:'sp',completed:true,reason:'OK'});}
  else if(id==='discovery'||id==='cameras'){pro({type:'start',id:'d',kind:id,target:'192.168.1.0/24',total:254});[['192.168.1.1','OpenWrt.lan','HTTP 80 · SSH 22'],['192.168.1.20','MacBook-Pro.lan',''],['192.168.1.35','chuangmi-camera.lan','RTSP 554'],['192.168.1.52','android-7f3a.lan','']].forEach(function(r){pro({type:'row',id:'d',ip:r[0],alive:true,name:r[1],hostname:r[1],service:r[2],ports:r[2]?[r[2]]:[]});});pro({type:'row',id:'d',stage:'progress',checked:254});pro({type:'done',id:'d',reason:'OK'});}
  else if(id==='poe'){click('[data-suite-action="add-device"]');setTimeout(function(){click('[data-suite-action="run"]');},30);}
  else if(id==='trace'){pro({type:'start',id:'t',kind:'trace',target:'223.5.5.5',total:30});[[1,gw,'hop',2.1],[2,'100.64.0.1','hop',6.4],[3,null,'timeout',null],[4,'202.97.12.5','hop',11.8],[5,'223.5.5.5','reached',12.3]].forEach(function(r){pro({type:'row',id:'t',ttl:r[0],ip:r[1],status:r[2],ms:r[3]});});pro({type:'done',id:'t',reason:'已到达目标'});}
  else if(id==='ssh'){pro({type:'start',id:'s',kind:'ssh',target:gw,total:1});['Welcome to OpenWrt 23.05\r\n','root@OpenWrt:~# uptime\r\n',' 21:04:11 up 12 days,  3:41,  load average: 0.08, 0.05, 0.01\r\n','root@OpenWrt:~# '].forEach(function(t){pro({type:'row',id:'s',text:t});});}
 }
})();
