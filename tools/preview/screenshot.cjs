// Screenshot the assembled preview at 390×844 (device scale 2) with Playwright's Chromium.
// Usage: node tools/preview/screenshot.cjs <preview-dir> <shots-dir>
// Playwright is not a project dependency: install it elsewhere and point PLAYWRIGHT_MODULE at it, e.g.
//   PLAYWRIGHT_MODULE=$HOME/.local/opt/pw/node_modules/playwright node tools/preview/screenshot.cjs build/preview build/preview/shots
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.resolve(process.argv[2]||'build/preview'),shots=path.resolve(process.argv[3]||path.join(dir,'shots'));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const views=[
 ['overview-light','signal=good&theme=light'],['overview-dark','signal=good&theme=dark'],
 ['overview-fair','signal=fair&theme=light'],['overview-weak','signal=weak&theme=light'],['overview-none','signal=none&theme=light'],
 ['overview-fair-dark','signal=fair&theme=dark'],['overview-weak-dark','signal=weak&theme=dark'],['overview-none-dark','signal=none&theme=dark'],
 ['channels-5-light','signal=good&theme=light&page=channels&band=5'],['channels-5-dark','signal=good&theme=dark&page=channels&band=5'],
 ['channels-24-light','signal=good&theme=light&page=channels&band=2.4'],['channels-5-high','signal=good&theme=light&page=channels&band=5&group=high'],
 ['networks-light','signal=good&theme=light&page=networks'],['professional-light','signal=good&theme=light&page=professional'],
 ['wide-overview-light','signal=good&theme=light',1280,860]
];
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch();fs.mkdirSync(shots,{recursive:true});
 const errors=[];
 for(const [name,query,w=390,h=844] of views){
  const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:2});
  page.on('pageerror',e=>errors.push(name+': '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push(name+': '+m.text());});
  await page.goto(`http://127.0.0.1:${port}/app/index.html?${query}`);
  await page.waitForTimeout(700);
  if(query.includes('group=high'))await page.click('[data-channel-group="high"]');
  await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(300);
  await page.screenshot({path:path.join(shots,name+'.png')});
  await page.screenshot({path:path.join(shots,name+'-full.png'),fullPage:true});
  await page.close();
 }
 await browser.close();server.close();
 console.log(errors.length?'ERRORS\n'+errors.join('\n'):'SHOTS_OK '+shots);
});
