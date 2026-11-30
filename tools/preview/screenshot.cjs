// Screenshot the assembled preview at 390×844 (device scale 2) with Playwright's Chromium.
// Usage: node tools/preview/screenshot.cjs <preview-dir> <shots-dir> [name-filter]
// Playwright is not a project dependency: install it elsewhere and point PLAYWRIGHT_MODULE at it, e.g.
//   PLAYWRIGHT_MODULE=$HOME/.local/opt/pw/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
// Each view writes <name>.png (the 390×844 viewport, bottom nav as on a phone). Views marked full also write
// <name>-full.png (whole page, bottom nav hidden so it does not cover content); views with an element write
// <name>.png of just that element.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.resolve(process.argv[2]||'build/preview'),shots=path.resolve(process.argv[3]||path.join(dir,'shots')),filter=process.argv[4]||'';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
// Mock a running Ping through the same events the native bridge sends.
const ping="document.querySelector('[data-pro-tool=\"ping\"]').click();onSuiteEvent({type:'start',id:'p',kind:'ping',target:'192.168.1.1',total:10});"+
 "[3.1,2.8,null,4.2,3.0,2.7].forEach((ms,i)=>onSuiteEvent(ms===null?{type:'row',id:'p',index:i+1,sent:true,status:'timeout',ip:'192.168.1.1',bytes:32}:{type:'row',id:'p',index:i+1,sent:true,status:'ok',ms,ip:'192.168.1.1',bytes:32}));";
const views=[];
for(const theme of ['light','dark']){
 const t=theme==='light'?'':'-dark',q='theme='+theme;
 views.push(
  {name:'overview'+(t||'-light'),q:'signal=good&'+q,full:true},
  {name:'overview-fair'+t,q:'signal=fair&'+q},{name:'overview-weak'+t,q:'signal=weak&'+q},{name:'overview-none'+t,q:'signal=none&'+q},
  {name:'channels-5'+(t||'-light'),q:'signal=good&page=channels&band=5&'+q,full:true},
  {name:'channels-24'+(t||'-light'),q:'signal=good&page=channels&band=2.4&'+q,full:true},
  {name:'chart-5-all'+t,q:'signal=good&page=channels&band=5&'+q,element:'.channel-chart-card'},
  {name:'chart-5-high'+t,q:'signal=good&page=channels&band=5&'+q,act:"document.querySelector('[data-channel-group=\"high\"]').click()",element:'.channel-chart-card'},
  {name:'chart-24'+t,q:'signal=good&page=channels&band=2.4&'+q,element:'.channel-chart-card'},
  {name:'networks'+(t||'-light'),q:'signal=good&page=networks&'+q,full:true},
  {name:'roaming'+(t||'-light'),q:'signal=good&page=roaming&'+q,full:true},
  {name:'professional'+(t||'-light'),q:'signal=good&page=professional&'+q,full:true},
  {name:'ping-running'+(t||'-light'),q:'signal=good&page=professional&'+q,act:ping,full:true},
  {name:'details-sheet'+(t||'-light'),q:'signal=good&'+q,act:"document.querySelector('.mini-network,.nearby-summary .network-row[data-network]').click()"},
  {name:'settings'+(t||'-light'),q:'signal=good&'+q,act:"document.querySelector('.mobile-settings').click()"});
}
views.push({name:'wide-overview-light',q:'signal=good&theme=light',w:1280,h:860});
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch();fs.mkdirSync(shots,{recursive:true});
 const errors=[];
 for(const v of views.filter(v=>v.name.includes(filter))){
  const page=await browser.newPage({viewport:{width:v.w||390,height:v.h||844},deviceScaleFactor:2});
  page.on('pageerror',e=>errors.push(v.name+': '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push(v.name+': '+m.text());});
  await page.goto(`http://127.0.0.1:${port}/app/index.html?${v.q}`);
  await page.waitForTimeout(700);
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
