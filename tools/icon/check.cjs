// Check the launcher vector drawable against the icon's source SVG.
// Usage: node tools/icon/check.cjs <source.svg> [out.png] [drawable.xml]
// Converts the drawable (vector, group translate, path with solid or aapt:attr gradient fill/stroke, alpha, caps)
// back to SVG, renders both at 432×432 in Playwright's Chromium (PLAYWRIGHT_MODULE, as in tools/preview), prints the
// pixel diff (MATCH: no channel off by more than 16, at most 0.1% of pixels off by more than 4) and writes a side-by-side PNG: source | drawable | difference (amplified ×8).
// Dev-only; it understands just the subset of VectorDrawable that ic_launcher.xml uses.
'use strict';
const fs=require('fs'),path=require('path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../..');
const [srcSvg,outPng,vdPath]=[process.argv[2],process.argv[3]||'icon-check.png',process.argv[4]||path.join(root,'app/src/main/res/drawable/ic_launcher.xml')];
if(!srcSvg){console.error('usage: node tools/icon/check.cjs <source.svg> [out.png] [drawable.xml]');process.exit(2);}

const attrs=s=>{const o={};for(const m of s.matchAll(/([\w:]+)="([^"]*)"/g))o[m[1].replace(/^android:/,'')]=m[2];return o;};
// #RGB, #ARGB, #RRGGBB, #AARRGGBB → [css colour, alpha]
function colour(c){let h=c.slice(1);if(h.length<=4)h=[...h].map(x=>x+x).join('');const a=h.length===8?parseInt(h.slice(0,2),16)/255:1;return ['#'+h.slice(-6),a];}
function vdToSvg(xml){
 const v=attrs(xml.match(/<vector\b[^>]*>/)[0]),defs=[];let body='',gid=0;
 const gradient=g=>{const a=attrs(g.match(/<gradient\b[^>]*>/)[0]),id='g'+(gid++);
  const stops=[...g.matchAll(/<item\b[^>]*\/>/g)].map(m=>{const s=attrs(m[0]),[c,al]=colour(s.color);return `<stop offset="${s.offset}" stop-color="${c}" stop-opacity="${+al.toFixed(4)}"/>`;}).join('');
  if(a.type==='radial')defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${a.centerX}" cy="${a.centerY}" r="${a.gradientRadius}">${stops}</radialGradient>`);
  else if(a.type==='linear'||!a.type)defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${a.startX}" y1="${a.startY}" x2="${a.endX}" y2="${a.endY}">${stops}</linearGradient>`);
  else throw new Error('unsupported gradient type '+a.type);
  return `url(#${id})`;};
 const tokens=xml.replace(/<!--[\s\S]*?-->/g,'').match(/<group\b[^>]*>|<\/group>|<path\b[^>]*\/>|<path\b[^>]*>[\s\S]*?<\/path>/g)||[];
 for(const t of tokens){
  if(t.startsWith('</group'))body+='</g>';
  else if(t.startsWith('<group')){const a=attrs(t);if(a.rotation||a.scaleX||a.scaleY)throw new Error('unsupported group transform');body+=`<g transform="translate(${a.translateX||0} ${a.translateY||0})">`;}
  else{const a=attrs(t.match(/<path\b[^>]*>/)[0]);let fill='none',stroke='none',fo=1,so=1;
   for(const m of t.matchAll(/<aapt:attr name="android:(fillColor|strokeColor)">([\s\S]*?)<\/aapt:attr>/g)){if(m[1]==='fillColor')fill=gradient(m[2]);else stroke=gradient(m[2]);}
   if(a.fillColor){const [c,al]=colour(a.fillColor);fill=c;fo=al;}if(a.strokeColor){const [c,al]=colour(a.strokeColor);stroke=c;so=al;}
   fo*=a.fillAlpha?+a.fillAlpha:1;so*=a.strokeAlpha?+a.strokeAlpha:1;
   body+=`<path d="${a.pathData}" fill="${fill}" fill-opacity="${+fo.toFixed(4)}" stroke="${stroke}" stroke-opacity="${+so.toFixed(4)}" stroke-width="${a.strokeWidth||0}" stroke-linecap="${a.strokeLineCap||'butt'}" stroke-linejoin="${a.strokeLineJoin||'miter'}"${a.fillType==='evenOdd'?' fill-rule="evenodd"':''}/>`;}
 }
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${v.viewportWidth} ${v.viewportHeight}"><defs>${defs.join('')}</defs>${body}</svg>`;
}

(async()=>{
 const vdSvg=vdToSvg(fs.readFileSync(vdPath,'utf8')),src=fs.readFileSync(srcSvg,'utf8');
 fs.writeFileSync(outPng.replace(/\.png$/,'')+'-drawable.svg',vdSvg);
 const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1360,height:460}});
 await page.setContent('<body style="margin:0;background:#fff"><canvas id="c" width="1336" height="440"></canvas></body>');
 const r=await page.evaluate(async([a,b])=>{
  const S=432,load=s=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s);});
  const draw=async s=>{const c=new OffscreenCanvas(S,S),x=c.getContext('2d');x.drawImage(await load(s),0,0,S,S);return x.getImageData(0,0,S,S);};
  const A=await draw(a),B=await draw(b),D=new ImageData(S,S);let max=0,sum=0,over4=0,over16=0;
  for(let i=0;i<A.data.length;i+=4){let m=0;for(let k=0;k<4;k++){const d=Math.abs(A.data[i+k]-B.data[i+k]);m=Math.max(m,d);sum+=d;}max=Math.max(max,m);if(m>4)over4++;if(m>16)over16++;
   const v=Math.min(255,m*8);D.data[i]=255;D.data[i+1]=255-v;D.data[i+2]=255-v;D.data[i+3]=255;}
  const c=document.getElementById('c'),x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  x.putImageData(A,4,4);x.putImageData(B,452,4);x.putImageData(D,900,4);
  return {pixels:S*S,maxChannelDiff:max,meanChannelDiff:+(sum/(S*S*4)).toFixed(4),pixelsOver4:over4,pixelsOver16:over16};
 },[src,vdSvg]);
 await page.locator('#c').screenshot({path:outPng});await browser.close();
 console.log(JSON.stringify(r));// Anti-aliasing may differ by a few levels along edges; anything larger, or widespread, is a real difference.
 const match=r.pixelsOver16===0&&r.pixelsOver4<=r.pixels*0.001;
 console.log('ICON_CHECK '+(match?'MATCH':'DIFFERS')+' '+path.resolve(outPng));
 if(!match)process.exitCode=1;
})().catch(e=>{console.error(e);process.exit(1);});
