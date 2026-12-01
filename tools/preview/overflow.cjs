// Fails when a page is wider than the phone: loads the primary pages (and the open sheets) in every language at a
// 360 px viewport and compares document.documentElement.scrollWidth with clientWidth. It also lists elements whose
// box ends beyond the right edge, so a single runaway label is named, not just counted.
// Usage: PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/overflow.cjs [preview-dir] [WxH]
// (default build/preview, 360x800; build the preview first with build.cjs). Exit code 1 on any overflow.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.resolve(process.argv[2]||'build/preview'),[W,H]=(process.argv[3]||'360x800').split('x').map(Number);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const langs=['zh-CN','zh-TW','en','ja','ko','tr','ru','de'];
const pages=[['overview',''],['overview-none','',  'none'],['overview-weak','','weak'],['channels-5','&page=channels&band=5'],['channels-24','&page=channels&band=2.4'],['channels-6','&page=channels&band=6'],['networks','&page=networks&vendors=1'],['toolbox','&page=professional&history=1'],['roaming','&page=roaming'],['glossary','&page=learn'],
 ['tool-ping','&page=professional&tool=ping&run=1'],['tool-speedtest','&page=professional&tool=speedtest&run=1'],['tool-health','&page=professional&tool=health&run=1'],['tool-subnet','&page=professional&tool=subnet&run=1'],['tool-trace','&page=professional&tool=trace&run=1'],['tool-discovery','&page=professional&tool=discovery&run=1'],
 ['sheet-details','&sheet=details'],['sheet-settings','&sheet=settings']];
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch(),bad=[],summary={};
 for(const lang of langs){summary[lang]=0;for(const [name,extra,signal] of pages){
  const page=await browser.newPage({viewport:{width:W,height:H}});
  await page.goto(`http://127.0.0.1:${port}/app/index.html?signal=${signal||'good'}&theme=light&lang=${lang}${extra}`);await page.waitForTimeout(500);
  await page.evaluate(()=>document.fonts.ready);
  const r=await page.evaluate(()=>{const de=document.documentElement,cw=de.clientWidth,out=[];
   // Elements that end beyond the right edge and are not inside something that scrolls sideways or clips on purpose.
   for(const el of document.querySelectorAll('body *')){const b=el.getBoundingClientRect();if(b.width===0||b.height===0||b.right<=cw+0.5)continue;
    let p=el.parentElement,ok=false;while(p&&p!==document.body){const s=getComputedStyle(p);if(/(auto|scroll|hidden)/.test(s.overflowX)&&p.getBoundingClientRect().right<=cw+0.5){ok=true;break;}p=p.parentElement;}
    if(!ok&&!el.closest('.glass-filter'))out.push((el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\s+/).join('.'):el.tagName.toLowerCase())+' '+Math.round(b.left)+'–'+Math.round(b.right));}
   const sheet=document.querySelector('dialog[open]');const sw=sheet?sheet.scrollWidth-sheet.clientWidth:0;
   return {sw:de.scrollWidth,cw,out:out.slice(0,4),sheet:sw};});
  summary[lang]=Math.max(summary[lang],r.sw);
  if(r.sw>r.cw||r.out.length||r.sheet>0)bad.push(`${lang} ${name}: scrollWidth ${r.sw} / ${r.cw}${r.sheet>0?', sheet scrolls sideways by '+r.sheet:''}${r.out.length?'; outside: '+r.out.join(', '):''}`);
  await page.close();}}
 await browser.close();server.close();
 console.log(`max scrollWidth at ${W}px: `+langs.map(l=>l+' '+summary[l]).join(', '));
 if(bad.length){console.log('OVERFLOW\n'+bad.join('\n'));process.exitCode=1;}else console.log('OVERFLOW_OK '+langs.length+' languages × '+pages.length+' views');
});
