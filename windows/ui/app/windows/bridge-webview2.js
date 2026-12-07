/* WiFi Clear for Windows: the page's window.Android on top of WebView2 messaging. See windows/ui/BRIDGE.md.
   Page -> shell: chrome.webview.postMessage({m:"<method>", a:[...args]}) for every method that returns nothing.
   Shell -> page: PostWebMessageAsJson({"event":"<callback>","data":<value>}) calls window[callback](data); the shell may
   also call the same globals with ExecuteScriptAsync, as the Android app does.
   isSystemDark() and systemLanguages() must answer at once, so they read state the shell keeps current: the shell injects
   window.__wificlearHost={dark,languages,...} with AddScriptToExecuteOnDocumentCreatedAsync before this file runs, and
   sends {"event":"state","data":{...}} when it changes. */
(function(){
 'use strict';
 var host=window.chrome&&window.chrome.webview;
 var state={dark:false,languages:'',version:'',os:''};
 var seed=window.__wificlearHost;if(seed&&typeof seed==='object')for(var k in seed)if(Object.prototype.hasOwnProperty.call(seed,k))state[k]=seed[k];
 // Methods the page calls on Android, with the same names and arguments (BRIDGE.md lists what each one must do).
 var methods=['refresh','scan','requestPermissions','openSettings','copyText','applyLanguage','applyAppearance',
  'stopProfessional','stopSuite','stopRoaming','lookupMac'];
 function post(name,args){if(!host)return;try{host.postMessage({m:name,a:args});return true;}catch(e){
  if(typeof window.onNativeError==='function')window.onNativeError('Windows could not receive the request.');
  return false;
 }}
 var bridge={platform:'windows'};
 methods.forEach(function(name){bridge[name]=function(){post(name,Array.prototype.slice.call(arguments));};});
 Object.entries({share:'txt',exportCSV:'csv',exportProject:'json',exportFieldReport:'html'}).forEach(function([method,format]){
  bridge[method]=function(text){
   const limit=10*1024*1024;
   if(typeof text!=='string'||text.length>limit){window.onNativeError?.('Export exceeds the 10 MiB limit.');return;}
   const bytes=new TextEncoder().encode(text);
   if(bytes.length>limit){window.onNativeError?.('Export exceeds the 10 MiB limit.');return;}
   if(!post('exportBegin',[format,bytes.length]))return;
   for(let offset=0;offset<bytes.length;offset+=384*1024){
    const end=Math.min(offset+384*1024,bytes.length);
    let binary='';
    for(let start=offset;start<end;start+=16384)
     binary+=String.fromCharCode(...bytes.subarray(start,Math.min(start+16384,end)));
    if(!post('exportChunk',[btoa(binary)]))return;
   }
   post('exportFinish',[]);
  };
 });
 bridge.runProfessional=function(raw){
  try{
   var config=JSON.parse(raw);
   if(config.kind==='sitecheck')raw=JSON.stringify({
    kind:'sitecheck',target:config.target,count:config.count,timeout:config.timeout,
    url:config.url,lanServer:config.lanServer,lanPort:config.lanPort,seconds:config.seconds
   });
   if(['discovery','cameras'].includes(config.kind))
    raw=JSON.stringify(config.services===true?{kind:config.kind,services:true}:{kind:config.kind});
  }catch(e){}
  explicit('runProfessional',[raw],'onProFailed');
 };
 function explicit(name,args,failed){
  if(navigator.userActivation?.isActive)return post(name,args);
  window[failed]?.();
  window.onNativeError?.('Start this network action from its Windows tool.');
 }
 bridge.startSuite=function(raw){explicit('startSuite',[raw],'onSuiteFailed');};
 bridge.startRoaming=function(target,interval){explicit('startRoaming',[target,interval],'onRoamStartFailed');};
 bridge.openTerminal=function(target,port,kind,user){explicit('openTerminal',[target,port,kind,user]);};
 // The fieldwork module validates and scales this user-selected local JPEG/PNG.
 let planPickerOpen=false, nextPlanPicker=0;
 bridge.pickPlanImage=function(){
  const input=document.getElementById('field-file');
  if(!input||!navigator.userActivation?.isActive)return;
  if(planPickerOpen||Date.now()<nextPlanPicker){
   window.onNativeError?.('Wait for the current floor plan picker to close.');
   return;
  }
  planPickerOpen=true;
  const close=()=>{
   planPickerOpen=false;nextPlanPicker=Date.now()+500;
   input.removeEventListener('change',close);input.removeEventListener('cancel',close);
  };
  input.addEventListener('change',close);input.addEventListener('cancel',close);
  input.addEventListener('change',event=>{
   if(!input.isConnected)window.FieldDesk?.change(event);
  },{once:true});
  try{input.showPicker();}catch(error){close();window.onNativeError?.('Windows could not open the floor plan picker.');}
 };
 bridge.isSystemDark=function(){return !!state.dark;};
 bridge.systemLanguages=function(){return String(state.languages||'');};
 // On a phone the back key at the root sends the app to the background; a desktop window stays where it is.
 bridge.minimize=function(){};
 // No AR survey, optical camera review or survey export on Windows: the page never shows their entries (desktop.js).
 ['openSurvey','exportSurvey','openCameraReview'].forEach(function(name){bridge[name]=function(){};});
 if(!host){
  document.addEventListener('DOMContentLoaded',function(){
   var shell=document.querySelector('.app-shell');if(shell)shell.style.display='none';
   var message=document.createElement('p');
   message.textContent=window.WifiI18n?WifiI18n.t('banner.browser'):'Open WiFi Clear in the Windows desktop app.';
   document.body.appendChild(message);
  });
  return;
 }
 Object.defineProperty(window,'Android',{value:Object.freeze(bridge),writable:false,configurable:false});
 Object.defineProperty(window,'__wificlearState',{value:function(){return JSON.parse(JSON.stringify(state));},writable:false,configurable:false});
 host.addEventListener('message',function(e){
  var msg=e.data;if(typeof msg==='string'){try{msg=JSON.parse(msg);}catch(x){return;}}
  if(!msg||typeof msg.event!=='string')return;
  if(msg.event==='state'){
   var next=msg.data||{},dark=state.dark,langs=state.languages;
   for(var k in next)if(Object.prototype.hasOwnProperty.call(next,k))state[k]=next[k];
   if(state.dark!==dark&&window.WifiAppearance)window.WifiAppearance.systemChanged(!!state.dark);
   if(state.languages!==langs&&window.WifiI18n)window.WifiI18n.systemChanged();
   return;
  }
  if(msg.event==='onScanProgress'){
   window.WifiWindowsScanProgress?.(msg.data);
   return;
  }
  if(msg.event==='onTerminalStatus'||msg.event==='onExportStatus'){
   const value=String(msg.data||'');
   const terminal=msg.event==='onTerminalStatus';
   const match=terminal&&/^error:([0-9]+)$/.exec(value);
   const allowed=terminal?['ssh-missing','telnet-missing','busy']:['saved','picker-failed','write-failed'];
   if(match)window.onNativeError?.(WifiI18n.t('win.terminal.error',{code:match[1]}));
   else if(allowed.includes(value))window.onNativeError?.(WifiI18n.t((terminal?'win.terminal.':'win.export.')+value));
   return;
  }
  if(['onNativeData','onNativeError','onProEvent','onProFailed','onSuiteEvent','onSuiteFailed','onMacResult','onRoamEvent','onRoamStartFailed','appBack'].indexOf(msg.event)<0)return;
  if((msg.event==='onProEvent'||msg.event==='onSuiteEvent')&&msg.data?.redirectRefused)
   msg.data.detail=WifiI18n.t('win.https.redirect');
  var diagnostics=window.WifiWindowsDiagnostics;
  if(diagnostics&&((msg.event==='onProEvent'&&diagnostics.event(msg.data))||
    (msg.event==='onProFailed'&&diagnostics.failed(msg.data))))return;
  var fn=window[msg.event];if(typeof fn==='function')fn(msg.data);
 });
})();
