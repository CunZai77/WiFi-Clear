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
 var methods=['refresh','scan','requestPermissions','openSettings','share','copyText','applyLanguage','applyAppearance',
  'exportCSV','exportProject','exportFieldReport','stopProfessional','startSuite','stopSuite','lookupMac'];
 function post(name,args){if(!host)return;try{host.postMessage({m:name,a:args});}catch(e){}}
 var bridge={platform:'windows'};
 methods.forEach(function(name){bridge[name]=function(){post(name,Array.prototype.slice.call(arguments));};});
 bridge.runProfessional=function(raw){
  try{
   var config=JSON.parse(raw);
   if(config.kind==='sitecheck')raw=JSON.stringify({kind:'sitecheck',target:config.target,count:config.count,timeout:config.timeout});
  }catch(e){}
  post('runProfessional',[raw]);
 };
 // The fieldwork module validates and scales this user-selected local JPEG/PNG.
 bridge.pickPlanImage=function(){var input=document.getElementById('field-file');if(input)input.click();};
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
  if(['onNativeData','onNativeError','onProEvent','onProFailed','onSuiteEvent','onSuiteFailed','onMacResult','appBack'].indexOf(msg.event)<0)return;
  var diagnostics=window.WifiWindowsDiagnostics;
  if(diagnostics&&((msg.event==='onProEvent'&&diagnostics.event(msg.data))||
    (msg.event==='onProFailed'&&diagnostics.failed(msg.data))))return;
  var fn=window[msg.event];if(typeof fn==='function')fn(msg.data);
 });
})();
