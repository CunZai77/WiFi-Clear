// Reference screenshots of the Windows desktop interface (windows/ui/app/preview.html with the mock shell).
// Usage: node windows/ui/tools/shots.cjs [filter]      writes windows/ui/preview/shots/ and windows/ui/preview/shots.json
//   filter: only views whose file name contains this text (the manifest is then left as it was).
// Playwright is not a project dependency: PLAYWRIGHT_MODULE=/path/to/node_modules/playwright.
// Each view also runs the layout checks in checks.cjs; failures are listed at the end and in shots.json.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {views,SIZES}=require('./views.cjs');
const check=require('./checks.cjs');
const ui=path.resolve(__dirname,'..'),shots=path.join(ui,'preview/shots'),filter=process.argv[2]||'';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.tsv':'text/plain'};
const list=views().filter(v=>v.file.includes(filter)&&!(process.env.SHOTS_RESUME&&fs.existsSync(path.join(shots,v.file))));
const server=http.createServer((req,res)=>{const p=path.join(ui,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(ui)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch(),problems=[],errors=[];let done=0;
 async function shoot(v){
  const ctx=await browser.newContext({viewport:{width:v.w,height:v.h},deviceScaleFactor:v.dpr||1,locale:v.lang==='en'?'en-US':'zh-CN'});
  const page=await ctx.newPage();
  page.on('pageerror',e=>errors.push(v.file+': '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push(v.file+': '+m.text());});
  await page.clock.setFixedTime(new Date('2026-12-01T09:41:00'));
  await page.goto(`http://127.0.0.1:${port}/app/preview.html?still=1&${v.q}`);
  await page.waitForTimeout(v.wait||700);
  if(v.act){try{await page.evaluate(v.act);}catch(e){errors.push(v.file+': '+e.message);}await page.waitForTimeout(400);}
  await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(150);
  const found=await page.evaluate(check.inPage);
  for(const f of found)problems.push(v.file+': '+f);
  const out=path.join(shots,v.file);fs.mkdirSync(path.dirname(out),{recursive:true});
  try{await page.screenshot({path:out,fullPage:!!v.full,timeout:45000});}finally{await ctx.close();}
  if(++done%25===0)console.log(done+'/'+list.length);
 }
 const queue=list.slice(),workers=Array.from({length:+(process.env.SHOTS_WORKERS||2)},async()=>{while(queue.length){const v=queue.shift();try{await shoot(v);}catch(e){errors.push(v.file+': '+String(e.message).split('\n')[0]);}}});
 await Promise.all(workers);
 await browser.close();server.close();
 if(!filter)fs.writeFileSync(path.join(ui,'preview/shots.json'),JSON.stringify({generated:'2026-12-01T09:41:00 (fixed clock)',sizes:SIZES,views:views().map(({file,group,title,state,size,theme,q,dpr,full})=>({file,group,title,state,size,theme,q,dpr,full}))},null,1)+'\n');
 console.log((problems.length?'LAYOUT PROBLEMS\n'+problems.join('\n')+'\n':'')+(errors.length?'PAGE ERRORS\n'+[...new Set(errors)].join('\n')+'\n':'')+'SHOTS '+list.length+' '+shots);
});
