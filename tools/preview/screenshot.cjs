// Screenshot the assembled preview at 390×844 (device scale 2; PREVIEW_SIZE=360x800 for another size) with Playwright's Chromium.
// Usage: node tools/preview/screenshot.cjs <preview-dir> <shots-dir> [name-filter]
// Playwright is not a project dependency: install it elsewhere and point PLAYWRIGHT_MODULE at it, e.g.
//   PLAYWRIGHT_MODULE=$HOME/.local/opt/pw/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
// Each view writes <name>.png (the 390×844 viewport, bottom nav as on a phone). Views marked full also write
// <name>-full.png (whole page, bottom nav hidden so it does not cover content); views with an element write
// <name>.png of just that element.
// With the filter "i18n", it instead writes <shots-dir>/i18n/<lang>/ for all eight languages: overview, channels, networks,
// toolbox, a running Ping, the details sheet and settings (each <name>.png plus <name>-full.png), and English in dark too.
// With the filter "fixes", it writes <shots-dir>/fixes/<360x800|390x844>/: every sheet, the in-app pickers, a confirmation,
// the vendor rows (registered, unregistered, locally administered BSSID) and the channel charts, light and dark, in
// Simplified Chinese (the test phone's language). PREVIEW_ONLY=<text> limits it to views whose name contains the text.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.resolve(process.argv[2]||'build/preview'),shots=path.resolve(process.argv[3]||path.join(dir,'shots')),filter=process.argv[4]||'';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const views=[],I18N=filter==='i18n',FIXES=filter==='fixes',RESTYLE=filter==='restyle',INSETS=filter==='insets';
// PREVIEW_SIZE=360x800 shoots the standard set at another viewport (the test phone renders 360 CSS px wide).
const [SW,SH]=(process.env.PREVIEW_SIZE||'390x844').split('x').map(Number);
if(INSETS){
 // Edge to edge: the phone's insets with a mock status bar and gesture handle (42,24 as on the test phone), plus three-button
 // navigation (28,48) and no insets (0,0), light and dark at 360x800. Written to <shots>/restyle/insets/.
 const pages=[['overview',''],['toolbox','&page=professional'],['tool-ping','&page=professional&tool=ping&run=1'],['sheet-settings','&sheet=settings'],['picker','&page=professional&tool=speedtest&click=%23content%20.picker-button']];
 for(const ins of ['42,24','28,48','0,0'])for(const theme of ['light','dark'])for(const [name,extra] of pages){if(ins!=='42,24'&&!/overview|tool-ping/.test(name))continue;
  views.push({name:`restyle/insets/${name}-${ins.replace(',','x')}-${theme}`,q:`signal=good&lang=zh-CN&theme=${theme}&insets=${ins}${extra}`,w:360,h:800});}
}
else
if(RESTYLE){
 // The data-dashboard restyle: every page, the sheets and ten tools, light and dark, at the test phone's 360x800 and at
 // 390x844, in Simplified Chinese; overview, channels, toolbox and Ping in English, German and Russian.
 const open=sel=>`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(b)b.click();})()`;
 const pages=[['overview',''],['overview-fair','',null,'fair'],['overview-weak','',null,'weak'],['overview-none','',null,'none'],
  ['channels-5','&page=channels&band=5'],['channels-24','&page=channels&band=2.4'],['channels-6','&page=channels&band=6'],
  ['networks','&page=networks'],['toolbox','&page=professional&history=1'],['tool-history','&page=professional&history=1',open('.tool-history-button')],
  ['reports','&page=professional',open('[data-pro-action="reports-center"]')],['roaming','&page=roaming'],['glossary','&page=learn'],
  ['sheet-details','&sheet=details'],['sheet-settings','&sheet=settings'],['sheet-help','&sheet=help'],['sheet-export','&sheet=export'],
  ['picker-speedtest','&page=professional&tool=speedtest',open('#content .picker-button')],
  ['confirm','&page=professional',"(()=>{WifiUI.confirm(WifiI18n.t('suite.deleteConfirm'),{confirm:WifiI18n.t('common.confirmDelete'),danger:true});})()"]];
 for(const t of ['ping','speedtest','health','subnet','trace','ssh','discovery','cameras','poe','interference','wifiview','coverage'])pages.push(['tool-'+t,'&page=professional&tool='+t+'&run=1'+(t==='ping'?'&series=long':'')]);
 for(const [w,h] of [[360,800],[390,844]])for(const theme of ['light','dark'])for(const [name,extra,act,signal] of pages)
  views.push({name:`restyle/${w}x${h}/${name}-${theme}`,q:`signal=${signal||'good'}&lang=zh-CN&theme=${theme}${extra}`,act,w,h,full:!/^(sheet|picker|confirm)/.test(name)});
 for(const lang of ['en','de','ru'])for(const [name,extra] of [['overview',''],['channels','&page=channels&band=5'],['toolbox','&page=professional'],['tool-ping','&page=professional&tool=ping&run=1']])
  views.push({name:`restyle/lang/${lang}/${name}`,q:`signal=good&theme=light&lang=${lang}${extra}`,w:360,h:800,full:true});
}
else
if(FIXES){
 // Device fixes: every sheet centred, the in-app pickers, the vendor rows and the 6 GHz chart, at both phone sizes.
 const open=sel=>`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)throw Error('missing ${sel.replace(/'/g,'')}');b.click();})()`;
 // Scroll the details sheet to the manufacturer rows and open their note.
 const vendorRows="(()=>{const rows=[...document.querySelectorAll('#sheet .advanced-row')],r=rows.find(x=>x.textContent.includes(WifiI18n.t('details.vendor')));r.querySelector('details').open=true;r.scrollIntoView({block:'start'});document.querySelector('#sheet').scrollTop-=150;})()";
 const list=[
  ['settings','&sheet=settings'],['export','&sheet=export'],['help','&sheet=help'],['details','&sheet=details'],
  ['details-scrolled','&sheet=details',"document.querySelector('#sheet').scrollTop=430"],
  ['vendor-registered','&page=networks&vendors=1&sheet=details&bssid=00:15:eb:3a:1b:02',vendorRows],
  ['vendor-unregistered','&page=networks&vendors=1&sheet=details&bssid=5c:a0:02:b0:db:38',vendorRows],
  ['vendor-local','&page=networks&vendors=1&sheet=details&bssid=7e:64:4a:9c:1e:06',vendorRows],
  ['picker-language','&sheet=settings',open('.picker-button.language-select')],
  ['picker-details','&sheet=details',open('.detail-picker-row .picker-button')],
  ['picker-sort','&page=networks',open('.picker-button.sort')],
  ['picker-speedtest','&page=professional&tool=speedtest',open('#content .picker-button')],
  ['tool-speedtest','&page=professional&tool=speedtest'],
  ['confirm','&page=professional',"(()=>{WifiUI.confirm(WifiI18n.t('suite.deleteConfirm'),{confirm:WifiI18n.t('common.confirmDelete'),danger:true});})()"],
  ['scan-refused','&page=channels&band=2.4&scan=refused',open('#scan-button')],
  ['channels-6','&page=channels&band=6'],['channels-24','&page=channels&band=2.4'],['channels-5','&page=channels&band=5']];
 for(const [w,h] of [[360,800],[390,844]])for(const theme of ['light','dark'])for(const [name,extra,act] of list){
  views.push({name:`fixes/${w}x${h}/${name}-${theme}`,q:'signal=good&lang=zh-CN&theme='+theme+extra,act,w,h});
  if(name.startsWith('channels-'))views.push({name:`fixes/${w}x${h}/chart-${name.slice(9)}-${theme}`,q:'signal=good&lang=zh-CN&theme='+theme+extra,element:'.channel-chart-card',w,h});
 }
}
else
if(I18N){
 const langs=['zh-CN','zh-TW','en','ja','ko','tr','ru','de'],pages=[['overview',''],['channels','&page=channels&band=5'],['networks','&page=networks'],['toolbox','&page=professional'],['tool-ping','&page=professional&tool=ping&run=1'],['details','&sheet=details'],['settings','&sheet=settings']];
 for(const lang of langs)for(const theme of lang==='en'?['light','dark']:['light'])for(const [n,extra] of pages)views.push({name:'i18n/'+lang+'/'+n+(theme==='dark'?'-dark':''),q:'signal=good&theme='+theme+'&lang='+lang+extra,full:!/details|settings/.test(n)});
}
else
for(const theme of ['light','dark']){
 const t='-'+theme,q='signal=good&theme='+theme;
 views.push(
  {name:'overview'+t,q,full:true},{name:'overview-none'+t,q:'signal=none&theme='+theme},
  {name:'channels-5'+t,q:q+'&page=channels&band=5',full:true},
  {name:'chart-5-all'+t,q:q+'&page=channels&band=5',element:'.channel-chart-card'},
  {name:'chart-24'+t,q:q+'&page=channels&band=2.4',element:'.channel-chart-card'},
  {name:'networks'+t,q:q+'&page=networks',full:true},
  {name:'networks-search'+t,q:q+'&page=networks&q=home'},
  {name:'networks-5ghz'+t,q:q+'&page=networks&filter=5'},
  {name:'toolbox'+t,q:q+'&page=professional',full:true},
  {name:'toolbox-history'+t,q:q+'&page=professional&history=1',full:true},
  {name:'tool-ping'+t,q:q+'&page=professional&tool=ping&run=1',full:true},
  {name:'tool-subnet'+t,q:q+'&page=professional&tool=subnet&run=1',full:true},
  {name:'tool-poe'+t,q:q+'&page=professional&tool=poe&run=1',full:true},
  {name:'tool-health'+t,q:q+'&page=professional&tool=health&run=1',full:true},
  {name:'tool-ssh'+t,q:q+'&page=professional&tool=ssh&run=1',full:true},
  {name:'tool-trace'+t,q:q+'&page=professional&tool=trace&run=1',full:true},
  {name:'roaming'+t,q:q+'&page=roaming',full:true},
  {name:'learn'+t,q:q+'&page=learn',full:true},
  {name:'details-sheet'+t,q:q+'&sheet=details'},
  {name:'settings'+t,q:q+'&sheet=settings'});
}
if(!I18N&&!FIXES&&!RESTYLE&&!INSETS)views.push({name:'wide-overview-light',q:'signal=good&theme=light',w:1280,h:860},{name:'wide-toolbox-light',q:'signal=good&theme=light&page=professional',w:1280,h:860},{name:'wide-tool-ping-light',q:'signal=good&theme=light&page=professional&tool=ping&run=1',w:1280,h:860},{name:'wide-networks-light',q:'signal=good&theme=light&page=networks',w:1280,h:860});
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch();fs.mkdirSync(shots,{recursive:true});
 const errors=[];
 for(const v of views.filter(v=>I18N||INSETS||RESTYLE&&v.name.includes(process.env.PREVIEW_ONLY||'')||!RESTYLE&&(FIXES?v.name.includes(process.env.PREVIEW_ONLY||''):v.name.includes(filter)))){
  const page=await browser.newPage({viewport:{width:v.w||SW,height:v.h||SH},deviceScaleFactor:2});
  page.on('pageerror',e=>errors.push(v.name+': '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push(v.name+': '+m.text());});
  await page.clock.setFixedTime(new Date('2026-12-01T09:41:00'));
  fs.mkdirSync(path.dirname(path.join(shots,v.name)),{recursive:true});
  await page.goto(`http://127.0.0.1:${port}/app/index.html?${v.q}`);
  await page.waitForTimeout(900);
  if(v.act){try{await page.evaluate(v.act);}catch(e){errors.push(v.name+': '+e.message);}await page.waitForTimeout(400);}
  await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(200);
  if(v.element){await page.addStyleTag({content:'.sidebar{display:none!important}'});await page.locator(v.element).first().screenshot({path:path.join(shots,v.name+'.png')});}
  else await page.screenshot({path:path.join(shots,v.name+'.png')});
  if(v.full){await page.addStyleTag({content:'.sidebar{display:none!important}main{padding-bottom:24px!important}.topbar{position:static!important}.dock{position:static!important;box-shadow:none!important;border:0!important;background:none!important;padding:0!important}body:after{display:none!important}'});await page.waitForTimeout(100);await page.screenshot({path:path.join(shots,v.name+'-full.png'),fullPage:true});}
  await page.close();
 }
 await browser.close();server.close();
 console.log(errors.length?'ERRORS\n'+errors.join('\n'):'SHOTS_OK '+shots);
});
