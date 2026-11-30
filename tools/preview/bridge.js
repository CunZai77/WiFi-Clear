/* Dev-only mock of the Android bridge for the browser preview. Never packaged into the APK.
   Query parameters: signal=good|fair|weak|none  theme=light|dark  page=overview|channels|networks|professional  band=2.4|5|6 */
(function(){
 'use strict';
 var q=new URLSearchParams(location.search);
 var signal=q.get('signal')||'good',theme=q.get('theme'),page=q.get('page'),band=q.get('band');
 if(theme==='light'||theme==='dark'){try{localStorage.setItem('theme',theme);}catch(e){}}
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
 var tick=0,scanState='idle';
 function jitter(base,i){return base+[0,-1,1,-2,0,1,-1,2,0,-3,1,0][(tick+i)%12];}
 function snapshot(){
  tick++;
  var list=nets.map(function(n,i){var r=n===home?(connected?rssi:-56):n.rssi;var o=Object.assign({},n,{rssi:jitter(r,i),ageMs:4000+i*700,center0:n.center0||n.frequency,center1:n.center1||0});return o;});
  var c={connected:connected};
  if(connected){var r=jitter(rssi,0);Object.assign(c,{ssid:home.ssid,bssid:home.bssid,rssi:r,frequency:home.frequency,linkSpeed:866,rxSpeed:866,txSpeed:780,standard:6,validated:true,ip:'192.168.1.23',gateway:'192.168.1.1',dns:['192.168.1.1']});list[0].rssi=r;}
  return {permission:true,locationEnabled:true,wifiEnabled:true,scanState:scanState,message:'',sampleTime:Date.now(),networks:list,connection:c};
 }
 function publish(){if(window.onNativeData)window.onNativeData(snapshot());}
 var api={
  isSystemDark:function(){return theme?theme==='dark':!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);},
  applyAppearance:function(){},
  refresh:function(){
   // Seed about 60 s of samples, then keep updating every 3 s like the app.
   for(var i=0;i<24;i++){offset+=2600;publish();}
   setInterval(publish,3000);
  },
  scan:function(){scanState='scanning';publish();setTimeout(function(){scanState='idle';publish();},1500);},
  requestPermissions:function(){},openSettings:function(){},minimize:function(){},
  share:function(text){console.log('[preview] share\n'+text);}
 };
 // Everything else the app may call (professional tools, roaming, survey…) is a no-op here.
 window.Android=typeof Proxy==='function'?new Proxy(api,{get:function(t,k){return k in t?t[k]:function(){console.log('[preview] Android.'+String(k)+' is not available in the browser preview');};}}):api;
 document.addEventListener('DOMContentLoaded',function(){
  setTimeout(function(){
   if(page&&page!=='overview'){var b=document.querySelector('.sidebar nav [data-page="'+page+'"]');if(b)b.click();}
   if(band){var x=document.querySelector('[data-band="'+band+'"]');if(x)x.click();}
  },0);
 });
})();
