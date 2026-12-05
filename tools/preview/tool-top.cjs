// Fails when opening a tool from the toolbox leaves the top bar under the status bar. For each window inset pair it loads
// the toolbox, presses the tool's row with a real pointer click (the same path a finger takes, including the smooth
// scrollIntoView that follows), waits for scrolling to settle and then checks that the whole top bar starts at or below
// the top inset and that the back button is fully on screen below it and is the element hit at its centre.
// Usage: PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tools/preview/tool-top.cjs [preview-dir] [WxH]
// (default build/preview, 360x800; build the preview first with build.cjs). TOOLTOP_ONLY=<id> limits it to one tool.
// Exit code 1 on any failure.
'use strict';
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.resolve(process.argv[2]||'build/preview'),[W,H]=(process.argv[3]||'360x800').split('x').map(Number);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml'};
const insetSets=[[0,0],[42,24],[28,48]];
const server=http.createServer((req,res)=>{const p=path.join(dir,decodeURIComponent(new URL(req.url,'http://x').pathname));if(!p.startsWith(dir)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'});fs.createReadStream(p).pipe(res);});
async function settle(page){let last=-1,same=0;for(let i=0;i<60&&same<4;i++){await page.waitForTimeout(50);const y=await page.evaluate(()=>scrollY);same=y===last?same+1:0;last=y;}return last;}
server.listen(0,'127.0.0.1',async()=>{
 const port=server.address().port,browser=await chromium.launch(),bad=[];let checked=0,ids=[];
 try{
  for(const [top,bottom] of insetSets){
   const url=`http://127.0.0.1:${port}/app/index.html?signal=good&theme=light&lang=zh-CN&page=professional&insets=${top},${bottom}`;
   if(!ids.length){const page=await browser.newPage({viewport:{width:W,height:H}});await page.goto(url);await page.waitForSelector('.pro-toolgrid [data-pro-tool]');ids=await page.$$eval('.pro-toolgrid [data-pro-tool]',els=>els.map(e=>e.dataset.proTool));await page.close();
    if(ids.length<25)bad.push(`toolbox lists ${ids.length} tools, expected 25`);}
   for(const id of ids.filter(i=>i.includes(process.env.TOOLTOP_ONLY||''))){
    const page=await browser.newPage({viewport:{width:W,height:H}});
    await page.goto(url);await page.waitForSelector(`.pro-toolgrid [data-pro-tool="${id}"]`);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(200);
    await page.click(`.pro-toolgrid [data-pro-tool="${id}"]`);
    await page.waitForSelector('body.in-tool .topbar-back',{state:'visible'});const y=await settle(page);
    const r=await page.evaluate(top=>{const bar=document.querySelector('.topbar'),back=document.querySelector('.topbar-back'),b=bar.getBoundingClientRect(),k=back.getBoundingClientRect(),hit=document.elementFromPoint(k.left+k.width/2,k.top+k.height/2);
     return {barTop:b.top,barBottom:b.bottom,backTop:k.top,backBottom:k.bottom,backLeft:k.left,backRight:k.right,w:innerWidth,h:innerHeight,hit:!!hit&&back.contains(hit),detail:!!document.querySelector('.pro-detail'),inset:top};},top);
    checked++;const fail=[];
    if(!r.detail)fail.push('no .pro-detail');
    if(r.barTop<top-0.5)fail.push(`top bar starts at y=${Math.round(r.barTop)}, under the ${top}px status bar`);
    if(r.backTop<top-0.5||r.backLeft<0||r.backRight>r.w||r.backBottom>r.h-bottom)fail.push(`back button at ${Math.round(r.backLeft)},${Math.round(r.backTop)}–${Math.round(r.backRight)},${Math.round(r.backBottom)} is not fully inside the safe area`);
    if(!r.hit)fail.push('back button is not the element at its own centre');
    if(fail.length)bad.push(`insets ${top},${bottom} ${id} (scrollY ${y}): ${fail.join('; ')}`);
    await page.close();}}
 }finally{await browser.close();server.close();}
 if(bad.length){console.log('TOOLTOP_FAIL\n'+bad.join('\n'));process.exitCode=1;}
 else console.log(`TOOLTOP_OK ${checked} tool openings (${ids.length} tools × ${insetSets.length} inset sets) at ${W}x${H}: top bar below the status bar, back button clear`);
});
