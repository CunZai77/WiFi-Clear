// Windows icon set for WiFi Clear, from the approved app icon (docs/wifi-clear-icon.svg, the source of ic_launcher).
// Usage: PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node windows/ui/tools/icon.cjs
// Writes windows/ui/icon/: wifi-clear.ico (16 to 256), png/wifi-clear-<size>.png, svg/wifi-clear-<size>.svg,
// and preview/shots/icon/icon-sizes.png (every size at 1:1 and at 8x, on light and dark title bars). Needs ImageMagick 7.
//
// 64 px and up use the approved artwork as it is. 16 to 48 px are drawn again on their own pixel grid: two arcs and
// the dot at 16, 20 and 24 px, three arcs from 32 px, whole-pixel stroke widths, every arc's top edge and every gap on
// whole pixels, and lighter arcs than the artwork's outer arc so each one stands out from the green tile.
'use strict';
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ui=path.resolve(__dirname,'..'),root=path.resolve(ui,'../..'),out=path.join(ui,'icon'),shotDir=path.join(ui,'preview/shots/icon');
const SIZES=[16,20,24,32,40,48,64,128,256];
const master=fs.readFileSync(path.join(root,'docs/wifi-clear-icon.svg'),'utf8');

const BG='<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#768D21"/><stop offset="1" stop-color="#465904"/></linearGradient>';
// Small sizes, in pixels. cy: arc centre; arcs: [radius at stroke centre, stroke width, colour]; dot: radius; a: half angle.
const SMALL={
 16:{rx:3.5,cy:12,a:45,dot:1.6,arcs:[[4,2,'#FFFCF0'],[8,2,'#FFFCF0']]},
 20:{rx:4.25,cy:14,a:45,dot:2,arcs:[[5,2,'#FFFCF0'],[9,2,'#FFFCF0']]},
 24:{rx:5,cy:17.5,a:45,dot:2.5,arcs:[[6,3,'#FFFCF0'],[11,3,'#FFFCF0']]},
 32:{rx:6.75,cy:23.5,a:45,dot:2.5,arcs:[[6,3,'#FFFCF0'],[11,3,'#FFFCF0'],[16,3,'#DDE2B2']]},
 40:{rx:8.5,cy:30.5,a:42,dot:3.5,arcs:[[8.5,4,'#FFFCF0'],[15.5,4,'#DDE2B2'],[22.5,4,'#C4CE86']]},
 48:{rx:10.25,cy:36,a:43,dot:4,arcs:[[9.5,5,'#FFFCF0'],[17.5,5,'#DDE2B2'],[25.5,5,'#C4CE86']]},
};
function small(s){
 const p=SMALL[s],cx=s/2,rad=p.a*Math.PI/180,f=n=>+n.toFixed(3);
 const arcs=p.arcs.map(([r,w,c])=>{const dx=r*Math.sin(rad),dy=r*Math.cos(rad);
  return `<path d="M${f(cx-dx)} ${f(p.cy-dy)}A${r} ${r} 0 0 1 ${f(cx+dx)} ${f(p.cy-dy)}" stroke="${c}" stroke-width="${w}"/>`;}).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
<defs>${BG}</defs>
<rect width="${s}" height="${s}" rx="${p.rx}" fill="url(#bg)"/>
<g fill="none" stroke-linecap="round">${arcs}</g>
<circle cx="${cx}" cy="${p.cy}" r="${p.dot}" fill="#FFFCF0"/>
</svg>
`;}
function large(s){
 return master.replace('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">',`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 108 108">`);
}
(async()=>{
 fs.mkdirSync(path.join(out,'png'),{recursive:true});fs.mkdirSync(path.join(out,'svg'),{recursive:true});fs.mkdirSync(shotDir,{recursive:true});
 const browser=await chromium.launch(),pngs=[];
 for(const s of SIZES){
  const svg=SMALL[s]?small(s):large(s),svgFile=path.join(out,'svg',`wifi-clear-${s}.svg`),png=path.join(out,'png',`wifi-clear-${s}.png`);
  fs.writeFileSync(svgFile,svg);
  const page=await browser.newPage({viewport:{width:s,height:s},deviceScaleFactor:1});
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
  await page.screenshot({path:png,omitBackground:true});await page.close();pngs.push(png);
 }
 await browser.close();
 // ICO: ImageMagick stores the 256 px entry as PNG and the others as 32-bit BMP with an alpha channel.
 execFileSync('magick',[...pngs,path.join(out,'wifi-clear.ico')]);
 // Comparison sheet: rows light 1:1, light 8x, dark 1:1, dark 8x; the 8x rows are nearest neighbour, so pixels show.
 const tmp=fs.mkdtempSync(path.join(require('os').tmpdir(),'icon-'));
 const row=(bg,zoom,name,sizes)=>{const cells=sizes.map(s=>{const c=path.join(tmp,`${name}-${s}.png`);
   const box=zoom?s*8+24:Math.max(s,64)+24;
   execFileSync('magick',['-size',`${box}x${box+24}`,`xc:${bg}`,'(',path.join(out,'png',`wifi-clear-${s}.png`),...(zoom?['-filter','point','-resize','800%']:[]),')','-gravity','center','-geometry','+0-8','-composite',
    '-fill',bg==='#F3F3F3'?'#444':'#ccc','-font','DejaVu-Sans','-pointsize','13','-gravity','south','-annotate','+0+6',`${s}px${zoom?' ×8':''}`,c]);return c;});
  const r=path.join(tmp,name+'.png');execFileSync('magick',[...cells,'-background',bg,'-gravity','south','+append',r]);return r;};
 // icon-sizes.png: every size at 1:1, and 16 to 64 px at 8x; icon-sizes-large-8x.png: 128 and 256 px at 8x.
 const SM=SIZES.filter(s=>s<=64),LG=SIZES.filter(s=>s>64);
 const rows=[row('#F3F3F3',false,'l1',SIZES),row('#F3F3F3',true,'l8',SM),row('#202020',false,'d1',SIZES),row('#202020',true,'d8',SM)];
 execFileSync('magick',[...rows,'-background','#888','-gravity','west','-append',path.join(shotDir,'icon-sizes.png')]);
 execFileSync('magick',[row('#F3F3F3',true,'L8',LG),row('#202020',true,'D8',LG),'-background','#888','-gravity','west','-append','-resize','50%',path.join(shotDir,'icon-sizes-large-8x.png')]);
 // Title bar and taskbar mock-ups at 100 %: the 16 px icon next to the window title, the 24 px icon on the taskbar (32 px at 150 %).
 const bar=(bg,fg,n)=>{const f=path.join(tmp,`bar-${n}.png`);execFileSync('magick',['-size','760x88',`xc:${bg}`,
   path.join(out,'png','wifi-clear-16.png'),'-geometry','+12+8','-composite','-fill',fg,'-font','DejaVu-Sans','-pointsize','12','-annotate','+38+20','WiFi Clear',
   path.join(out,'png','wifi-clear-24.png'),'-geometry','+300+52','-composite',path.join(out,'png','wifi-clear-32.png'),'-geometry','+360+48','-composite',
   '-annotate','+410+70','taskbar 24 px (100 %%) · 32 px (150 %%)',f]);return f;};
 execFileSync('magick',[bar('#F3F3F3','#1a1a1a','l'),bar('#202020','#f0f0f0','d'),bar('#5E7412','#ffffff','accent'),'-append','-filter','point','-resize','200%',path.join(shotDir,'icon-titlebar.png')]);
 fs.rmSync(tmp,{recursive:true,force:true});
 console.log(execFileSync('magick',['identify',path.join(out,'wifi-clear.ico')]).toString().trim());
})();
