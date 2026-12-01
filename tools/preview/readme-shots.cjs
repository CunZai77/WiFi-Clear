// Regenerate the three README screenshots in docs/screenshots/ from the browser preview (sample data, light theme).
// Usage: node tools/preview/readme-shots.cjs [out-dir]   (default: docs/screenshots)
// Needs Playwright's Chromium (PLAYWRIGHT_MODULE, as for screenshot.cjs). Builds the preview into build/readme-preview
// first, captures a 412×942 viewport at device scale 2 (824×1884 PNG, the framing the README table expects), then
// pins the clock so the status line reads the same time on every run, can open a <details> list so the page runs
// on under the bottom navigation the way it does on a phone, and shrinks each file with ImageMagick (256-colour palette) when `magick` is on PATH.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'build/readme-preview');
const out=path.resolve(process.argv[2]||path.join(root,'docs/screenshots'));
const shots=[
 {name:'connection-overview',q:'signal=good&theme=light'},
 {name:'channel-recommendations',q:'signal=good&theme=light&page=channels&band=5'},
 {name:'continuous-ping',q:'signal=good&theme=light&page=professional&tool=ping&run=1&series=long',open:'details.ping-list'},
];
execFileSync(process.execPath,[path.join(__dirname,'build.cjs'),dir],{stdio:'inherit'});
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
let magick=true;try{execFileSync('magick',['-version'],{stdio:'ignore'});}catch(e){magick=false;}
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch(),errors=[];fs.mkdirSync(out,{recursive:true});
 for(const s of shots){
  const page=await browser.newPage({viewport:{width:412,height:942},deviceScaleFactor:2});
  page.on('pageerror',e=>errors.push(s.name+': '+e.message));page.on('console',m=>{if(m.type()==='error')errors.push(s.name+': '+m.text());});
  await page.clock.setFixedTime(new Date('2026-12-01T09:41:00'));
  await page.goto(`http://127.0.0.1:${port}/app/index.html?${s.q}`);
  await page.waitForTimeout(900);
  await page.evaluate(()=>document.fonts.ready);
  // Hide the text caret and finish any transition so repeated runs give the same pixels.
  await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}'});
  if(s.open)await page.evaluate(sel=>{const el=document.querySelector(sel);if(!el)throw new Error('open: missing '+sel);el.open=true;},s.open);
  await page.waitForTimeout(300);
  const file=path.join(out,s.name+'.png');
  await page.screenshot({path:file});
  await page.close();
  if(magick)execFileSync('magick',[file,'-strip','-dither','None','-colors','256','-define','png:compression-level=9','-define','png:exclude-chunks=date,time','PNG8:'+file]);
  console.log(s.name+'.png '+fs.statSync(file).size+' bytes');
 }
 await browser.close();server.close();
 if(errors.length){console.error('ERRORS\n'+errors.join('\n'));process.exitCode=1;}else console.log('README_SHOTS_OK '+out);
});
