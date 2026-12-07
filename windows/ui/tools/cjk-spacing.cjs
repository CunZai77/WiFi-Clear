// Before/after screenshots of Chinese letter-spacing with Microsoft YaHei as the CJK font, as on Windows.
// Usage: PLAYWRIGHT_MODULE=… FONTCONFIG_FILE=<a fonts.conf aliasing "Microsoft YaHei" to a font with similar metrics,
//   e.g. WenQuanYi Micro Hei> node windows/ui/tools/cjk-spacing.cjs <folder holding an older app/> <output folder>
// Writes <page>-before.png and <page>-after.png (1280×800, zh-CN) for overview, networks and toolbox; the sheets in
// preview/shots/cjk-spacing/ put them side by side with a 2× crop of the top left (ImageMagick).
'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);const http=require('http'),fs=require('fs'),path=require('path');
const roots={after:require('path').resolve(__dirname,'..'),before:process.argv[2]};const out=process.argv[3];
const srv=root=>new Promise(ok=>{const s=http.createServer((q,r)=>{const p=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname));if(!fs.existsSync(p)||fs.statSync(p).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'content-type':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.woff2')?'font/woff2':'text/javascript'});fs.createReadStream(p).pipe(r);});s.listen(0,()=>ok(s));});
(async()=>{const b=await chromium.launch();fs.mkdirSync(out,{recursive:true});
for(const [k,root] of Object.entries(roots)){const s=await srv(root);
 for(const [name,q] of [['overview','page=overview'],['networks','page=networks&noside=1'],['toolbox','page=professional']]){
  const pg=await b.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1,locale:'zh-CN'});
  await pg.clock.setFixedTime(new Date('2026-12-01T09:41:00'));
  await pg.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent=':root,html[lang]{--font:"Geist","Microsoft YaHei",sans-serif!important}';document.head.appendChild(st);}));
  await pg.goto(`http://127.0.0.1:${s.address().port}/app/preview.html?still=1&lang=zh-CN&${q}`);await pg.waitForTimeout(900);await pg.evaluate(()=>document.fonts.ready);
  await pg.screenshot({path:path.join(out,`${name}-${k}.png`)});await pg.close();}
 s.close();}
await b.close();})();
