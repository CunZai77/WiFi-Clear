/* WiFi Clear for Windows: the desktop layer over the shared interface (app/src/main/assets).
   Runs after the tool modules and before app.js. It never changes a shared file; it
   - removes the entries Windows cannot back (AR survey, optical camera check), so no empty entry is left,
   - adds the Windows-only states (no wireless adapter, cached scan) the Android data never has,
   - on wide windows: a connection card on Overview and the network details docked beside the list,
   - maps desktop keys: Esc and Alt+← go back, F5 rescans; Ctrl+R / Ctrl+F5 never reload the page.
   Layout itself is in desktop.css. */
(function(){
 'use strict';
 var root=document.documentElement,T=function(k,p){return window.WifiI18n?WifiI18n.t(k,p):'';};
 var wide=window.matchMedia('(min-width:1100px)');
 var live=!!(window.chrome&&window.chrome.webview);
 // 1. Tools Windows cannot run. The walk test ("walk") is the camera AR survey: it needs ARCore pose tracking and a
 // phone camera. Measuring by hand stays available in the grid survey ("survey") and the coverage test. The optical
 // camera check needs a rear camera with a flash. Everything else in the toolbox stays.
 var UNSUPPORTED_TOOLS=['walk'];
 try{var tools=window.WifiProfessional&&WifiProfessional.tools;if(tools)for(var i=tools.length-1;i>=0;i--)if(UNSUPPORTED_TOOLS.indexOf(tools[i].id)>=0)tools.splice(i,1);}catch(e){}
 var REMOVE=['[data-pro-recent="walk"]','[data-extra-action="optical-review"]','[data-extra-action="ar"]','#sheet-body .setting-tip'];
 if(live){
  UNSUPPORTED_TOOLS.forEach(function(id){REMOVE.push('[data-pro-recent="'+id+'"]','[data-open-tool="'+id+'"]');});
  REMOVE.push('[data-field-action="monitor-sound"]');
  var security=WifiCore.security;
  WifiCore.security=function(cap){return cap==='[WINDOWS-PROTECTED-UNKNOWN]'?T('common.unknown'):security(cap);};
 }

 var last=null, scanProgress='';
 function data(){return last||{};}
 // Keep the latest snapshot for the Windows-only parts (app.js keeps its own copy). app.js assigns window.onNativeData
 // when it runs, and the shell may call it any time after; the wrapper sees every snapshot.
 (function(){var inner=null;function wrapper(d){last=d;if(d.scanState!=='scanning')scanProgress='';var r=inner?inner.apply(this,arguments):undefined;patch();setTimeout(autoDetails,0);return r;}
  Object.defineProperty(window,'onNativeData',{configurable:true,get:function(){return inner?wrapper:undefined;},set:function(fn){inner=typeof fn==='function'?fn:null;}});})();
 window.WifiWindowsScanProgress=function(state){
  if(['queued','running','failed'].includes(state)){scanProgress=state;patch();}
 };
 function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function page(){var m=/\bpage-(\w+)/.exec(document.body.className);return m?m[1]:'overview';}

 // 2. Windows-only states.
 function adapterMissing(){var a=data().adapter;return !!a&&a.present===false;}
 function patchStates(){
  var banner=document.getElementById('status-banner');
  if(banner&&adapterMissing()){
   var html='<div class="notice win-notice"><span data-icon="wifi"></span><span><b>'+esc(T('win.noAdapter.title'))+'</b><br>'+esc(T('win.noAdapter.body'))+'</span><button data-action="wifi-settings">'+esc(T('win.noAdapter.button'))+'</button></div>';
   if(banner.getAttribute('data-win')!=='noadapter'||!banner.querySelector('.win-notice')){banner.innerHTML=html;banner.setAttribute('data-win','noadapter');icons(banner);}
  }else if(banner)banner.removeAttribute('data-win');
  if(banner&&last?.windowsScan&&['failed','unconfirmed'].includes(last.windowsScan.status)){
   const notice=banner.querySelector('.notice>span:not([data-icon])');
   if(notice&&last.permission&&last.wifiEnabled&&!adapterMissing())notice.textContent=T('win.scan.cached');
  }
  const progress=banner?.querySelector('.win-scan-progress');
  if(progress&&!scanProgress)progress.remove();
  else if(banner&&scanProgress){
   const text=T('win.scan.'+scanProgress);
   if(progress){if(progress.textContent!==text)progress.textContent=text;}
   else{
    const message=document.createElement('div');message.className='notice win-scan-progress';
    message.textContent=text;banner.append(message);
   }
  }
  // Overview head and hero when there is no adapter or the radio is off: say which, not just "not connected".
  var d=data(),head=document.querySelector('#content .ov-head .ov-id:not(button)');
  // Before the first snapshot the shared page would say "not connected"; say it is still reading.
  if(head&&!last&&window.Android){var lb=head.querySelector('b'),ls=head.querySelector('.connection-state');if(lb)lb.textContent=T('banner.loading');if(ls)ls.textContent='';}
  if(head&&(adapterMissing()||d.wifiEnabled===false)){
   var b=head.querySelector('b'),s=head.querySelector('.connection-state'),missing=adapterMissing();
   if(b)b.textContent=T(missing?'win.noAdapter.head':'win.radioOff.head');if(s)s.textContent=T(missing?'win.noAdapter.hint':'win.radioOff.hint');
   var entry=document.querySelector('#content .hero .sub-entry.is-wide');
   if(entry&&missing){var eb=entry.querySelector('.sub-text b'),es=entry.querySelector('.sub-text small');if(eb)eb.textContent=T('win.noAdapter.button');if(es)es.textContent=T('win.noAdapter.hint');}
  }
  // A scan Windows answered from its cache: rows older than two minutes already say "older"; the list meta says cached.
  var meta=document.querySelector('#content .list-meta');
  const freshness=d.windowsScan?.freshness;
  if(meta&&(d.scanState==='failed'||freshness==='cache'||freshness==='mixed')&&(d.networks||[]).length&&!meta.querySelector('.win-cached'))
   meta.insertAdjacentHTML('beforeend',' <span class="tag is-warn win-cached">'+esc(T(freshness==='mixed'?'win.mixed':'win.cached'))+'</span>');
 }
 function icons(scope){
  // The shared icon set renders [data-icon] on every app render; for markup added here between renders, copy a drawn one.
  (scope||document).querySelectorAll('[data-icon]').forEach(function(e){if(e.firstChild)return;var src=document.querySelector('[data-icon="'+e.getAttribute('data-icon')+'"] svg');if(src)e.innerHTML=src.outerHTML;});
 }

 // 3. Overview on wide windows: the connection parameters Windows reports, next to the signal console.
 function connectionCard(){
  var ov=document.querySelector('#content .overview');if(!ov)return;
  var old=ov.querySelector('.win-conn');
  var c=data().connection||{};
  if(!c.connected||adapterMissing()){if(old)old.remove();ov.classList.remove('has-conn');return;}
  var C=window.WifiCore,band=C&&c.frequency?C.band(c.frequency):'',ch=C&&c.frequency?C.channel(c.frequency):'';
  var scan=(data().networks||[]).filter(function(n){return n.bssid===c.bssid;})[0]||{};
  var sec=c.auth||(scan.capabilities&&C?C.security(scan.capabilities):'');
  var dash='—',rate=function(v){return v>0?v+' Mbps':dash;};
  var rows=[
   [T('common.bssid'),c.bssid||dash,'mono'],
   [T('win.connection.protocol'),(c.phy||(C&&c.standard?C.standard(c.standard):''))||dash],
   [T('common.channel'),ch?ch+(band?' · '+band+' GHz':'')+(scan.width?' · '+scan.width+' MHz':''):dash],
   [T('win.connection.security'),sec||dash],
   [T('win.connection.rxtx'),c.rxSpeed>0||c.txSpeed>0?rate(c.rxSpeed)+' / '+rate(c.txSpeed):dash],
   [T('win.connection.ipv4'),c.ip||dash,'mono'],
   [T('win.connection.gateway'),c.gateway||dash,'mono'],
   [T('win.connection.dns'),(c.dns||[]).join(', ')||dash,'mono']];
  var html='<div class="card-title"><h2>'+esc(T('win.connection'))+'</h2><button class="link" data-action="connection">'+esc(T('win.connection.details'))+'</button></div><dl class="win-conn-list">'+rows.map(function(r){return '<div><dt>'+esc(r[0])+'</dt><dd'+(r[2]?' class="'+r[2]+'"':'')+'>'+esc(r[1])+'</dd></div>';}).join('')+'</dl>';
  if(old){if(old.getAttribute('data-html')!==html){old.innerHTML=html;old.setAttribute('data-html',html);}}
  else{var s=document.createElement('section');s.className='card win-conn';s.setAttribute('aria-label',T('win.connection'));s.innerHTML=html;s.setAttribute('data-html',html);var hero=ov.querySelector('.hero');if(hero)hero.after(s);else ov.appendChild(s);}
  ov.classList.add('has-conn');
 }

 // Tool pages on wide windows: the "switch tool" list becomes an always-open rail beside the tool (desktop.css).
 function toolRail(){
  var content=document.getElementById('content'),sw=content&&content.querySelector(':scope>.disclosure-group>details.tool-switch');
  content.classList.toggle('win-tool-page',!!sw);
  content.querySelectorAll(':scope>.win-rail').forEach(function(g){if(!sw||g!==sw.parentElement)g.classList.remove('win-rail');});
  if(!sw)return;
  sw.parentElement.classList.add('win-rail');
  if(wide.matches&&!sw.open)sw.open=true;
 }

 // 4. Settings: the about block, and nothing that only concerns Android.
 function patchSettings(){
  var body=document.getElementById('sheet-body');if(!body||!body.querySelector('#settings-author'))return;
  document.getElementById('sheet').classList.add('win-settings');
  var author=body.querySelector('#settings-author');
  if(!body.querySelector('.win-about')){
   var h=document.createElement('h2');h.className='win-about';h.textContent=T('win.about');author.before(h);
   var lines=body.querySelector(':scope>p:last-child');
   if(lines&&!lines.querySelector('.win-build')){
    const version=window.__wificlearState?.().version;
    if(version&&lines.firstChild?.nodeType===Node.TEXT_NODE)lines.firstChild.textContent='WiFi Clear '+version;
    lines.insertAdjacentHTML('afterbegin','<span class="win-build">'+esc(T('win.about.build'))+'</span><br>');
   }
   if(lines&&!lines.querySelector('.win-license'))lines.insertAdjacentHTML('beforeend','<br><span class="win-license">'+esc(T('win.about.license'))+'</span>');
  }
 }

 // 5. Network details beside the list on wide windows (non-modal, so the list stays usable).
 var sheet=null;
 function dockable(){return wide.matches&&(page()==='networks'||page()==='channels')&&!new URLSearchParams(location.search).get('noside');}
 function dockDetails(){
  sheet=sheet||document.getElementById('sheet');if(!sheet)return;
  var isDetail=sheet.classList.contains('wifi-detail-sheet');
  if(sheet.open&&isDetail&&dockable()&&!sheet.classList.contains('win-docked')){
   var top=sheet.scrollTop;sheet.close();sheet.classList.add('win-docked');sheet.show();sheet.focus({preventScroll:true});sheet.scrollTop=top;
  }
  if(sheet.classList.contains('win-docked')&&(!sheet.open||!isDetail||!dockable())){
   var wasOpen=sheet.open&&isDetail;sheet.classList.remove('win-docked');if(sheet.open){sheet.close();if(wasOpen&&!dockable()&&!isLeaving)sheet.showModal();}
  }
  document.body.classList.toggle('win-has-dock',!!(sheet.open&&sheet.classList.contains('win-docked')));
  document.body.classList.toggle('dialog-open',!!document.querySelector('dialog[open]:not(.win-docked)'));
 }
 var isLeaving=false;
 // Open the current network's details when Networks is shown on a wide window, so the right column is never empty.
 function autoDetails(){
  if(!dockable()||page()!=='networks'||(sheet&&sheet.open)||autoDone[page()])return;
  var row=document.querySelector('#content .current-strip[data-network],#content [data-network]');
  if(row){autoDone[page()]=true;row.click();}
 }
 var autoDone={};

 // Chinese, Japanese and Korean text never gets the negative tracking style.css gives Geist (headings, the big
 // console reading, the signal tiers, the compact sidebar labels): with Microsoft YaHei, Yu Gothic or Malgun Gothic
 // the strokes of neighbouring characters touch. Elements whose text has no CJK keep it, so Latin and digits look as before.
 var TIGHT='h1,h2,h3,h4,.console-value b,.tiers span,.sidebar nav button',CJK=/[\u1100-\u11ff\u2e80-\u2fdf\u3000-\u30ff\u3130-\u318f\u31f0-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|[\ud840-\ud87f][\udc00-\udfff]/;
 function cjkSpacing(){document.querySelectorAll(TIGHT).forEach(function(e){var on=CJK.test(e.textContent||'');if(on!==e.classList.contains('win-cjk'))e.classList.toggle('win-cjk',on);});}

 var busy=false;
 function integrationNotes(){
  if(!live)return;
  if(window.WifiWindowsDiagnostics)window.WifiWindowsDiagnostics.mount();
 }
 function patch(){
  if(busy)return;busy=true;observer.disconnect();
  try{
   REMOVE.forEach(function(sel){document.querySelectorAll(sel).forEach(function(e){e.remove();});});
   patchStates();
   if(wide.matches&&page()==='overview')connectionCard();else{var c=document.querySelector('.win-conn');if(c)c.remove();}
   patchSettings();dockDetails();toolRail();integrationNotes();cjkSpacing();
   if(page()!=='networks')autoDone={};
  }catch(e){if(window.console)console.error(e);}
  observe();busy=false;
 }
 var observer=new MutationObserver(patch);
 function observe(){observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','class'],characterData:true});}

 document.addEventListener('DOMContentLoaded',function(){
  var nav=document.querySelector('.sidebar nav');
  if(nav)nav.addEventListener('click',function(){isLeaving=true;setTimeout(function(){isLeaving=false;patch();autoDetails();},0);},true);
  wide.addEventListener('change',function(){patch();});
  patch();observe();
  // Closing the docked panel with its ✕ button.
  document.addEventListener('click',function(e){var b=e.target.closest('#sheet [data-action="close"]');if(b&&sheet&&sheet.classList.contains('win-docked')){sheet.close();patch();}},true);
 });

 // 6. Keys. Esc closes the docked panel or goes back one level (never minimizes the window); F5 rescans.
 document.addEventListener('keydown',function(e){
  if(e.defaultPrevented)return;
  var k=e.key;
  if((k==='F5')||(e.ctrlKey&&(k==='r'||k==='R'))){e.preventDefault();if(live&&page()!=='professional')window.Android.scan();else if(page()!=='professional')document.getElementById('scan-button')?.click();return;}
  var typing=/^(INPUT|TEXTAREA|SELECT)$/.test((e.target&&e.target.tagName)||'');
  if(k==='Escape'&&sheet&&sheet.classList.contains('win-docked')&&sheet.open){e.preventDefault();sheet.close();patch();return;}
  if((k==='Escape'&&!typing&&!document.querySelector('dialog[open]'))||(e.altKey&&k==='ArrowLeft')||k==='BrowserBack'){if(window.appBack){e.preventDefault();window.appBack();}}
 });
 // Mouse back button.
 window.addEventListener('mouseup',function(e){if(e.button===3&&window.appBack){e.preventDefault();window.appBack();}});
})();
