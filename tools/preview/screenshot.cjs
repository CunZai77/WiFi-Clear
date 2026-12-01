// Screenshot the assembled preview at 390×844 (device scale 2) with Playwright's Chromium.
// Usage: node tools/preview/screenshot.cjs <preview-dir> <shots-dir> [name-filter]
// Playwright is not a project dependency: install it elsewhere and point PLAYWRIGHT_MODULE at it, e.g.
//   PLAYWRIGHT_MODULE=$HOME/.local/opt/pw/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
// Each view writes <name>.png (the 390×844 viewport, bottom nav as on a phone). Views marked full also write
// <name>-full.png (whole page, bottom nav hidden so it does not cover content); views with an element write
// <name>.png of just that element.
// With the filter "i18n", it instead writes <shots-dir>/i18n/<lang>/ for all eight languages: overview, channels, networks,
// toolbox, a running Ping, the details sheet and settings (each <name>.png plus <name>-full.png), and English in dark too.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.resolve(process.argv[2]||'build/preview'),shots=path.resolve(process.argv[3]||path.join(dir,'shots')),filter=process.argv[4]||'';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const views=[],I18N=filter==='i18n';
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
if(!I18N)views.push({name:'wide-overview-light',q:'signal=good&theme=light',w:1280,h:860},{name:'wide-toolbox-light',q:'signal=good&theme=light&page=professional',w:1280,h:860},{name:'wide-tool-ping-light',q:'signal=good&theme=light&page=professional&tool=ping&run=1',w:1280,h:860},{name:'wide-networks-light',q:'signal=good&theme=light&page=networks',w:1280,h:860});
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch();fs.mkdirSync(shots,{recursive:true});
 const errors=[];
 for(const v of views.filter(v=>I18N||v.name.includes(filter))){
  const page=await browser.newPage({viewport:{width:v.w||390,height:v.h||844},deviceScaleFactor:2});
  page.on('pageerror',e=>errors.push(v.name+': '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push(v.name+': '+m.text());});
  await page.clock.setFixedTime(new Date('2026-12-01T09:41:00'));
  fs.mkdirSync(path.dirname(path.join(shots,v.name)),{recursive:true});
  await page.goto(`http://127.0.0.1:${port}/app/index.html?${v.q}`);
  await page.waitForTimeout(900);
  if(v.act){try{await page.evaluate(v.act);}catch(e){errors.push(v.name+': '+e.message);}await page.waitForTimeout(400);}
  await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(200);
  if(v.element){await page.addStyleTag({content:'.sidebar{display:none!important}'});await page.locator(v.element).first().screenshot({path:path.join(shots,v.name+'.png')});}
  else await page.screenshot({path:path.join(shots,v.name+'.png')});
  if(v.full){await page.addStyleTag({content:'.sidebar{display:none!important}main{padding-bottom:24px!important}.topbar{position:static!important}'});await page.waitForTimeout(100);await page.screenshot({path:path.join(shots,v.name+'-full.png'),fullPage:true});}
  await page.close();
 }
 await browser.close();server.close();
 console.log(errors.length?'ERRORS\n'+errors.join('\n'):'SHOTS_OK '+shots);
});
