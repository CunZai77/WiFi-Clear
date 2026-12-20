// Assemble the Windows desktop interface: the Android interface from app/src/main/assets plus the desktop layer in
// windows/ui/src, written to windows/ui/app/ (the folder the Windows shell loads with WebView2).
// Usage: node windows/ui/build.cjs          write windows/ui/app/
//        node windows/ui/build.cjs --check  exit 1 when windows/ui/app/ differs from what the sources would produce
// Nothing in app/src/main/assets is changed; the Android and iOS builds never read windows/.
'use strict';
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'../..'),assets=path.join(root,'app/src/main/assets'),src=path.join(__dirname,'src'),out=path.join(__dirname,'app');
const check=process.argv.includes('--check');
const files=new Map(); // relative path -> Buffer
function walk(dir,base,skip){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const a=path.join(dir,e.name),rel=path.posix.join(base,e.name);if(skip&&skip(rel))continue;if(e.isDirectory())walk(a,rel,skip);else files.set(rel,fs.readFileSync(a));}}
walk(assets,'');
require('./adapt.cjs')(files);
// The desktop layer lives in app/windows/ so it never shadows an Android asset.
for(const name of ['bridge-webview2.js','mock-bridge.js','i18n-windows.js','desktop.js','desktop.css','diagnostics.js'])files.set('windows/'+name,fs.readFileSync(path.join(src,name)));
const html=fs.readFileSync(path.join(assets,'index.html'),'utf8');
function page(bridge){
 const need=(s)=>{if(!html.includes(s))throw new Error('app index.html changed: cannot find '+s);};
 need('<script src="compat.js');need('<link rel="stylesheet" href="style.css');need('<script src="app.js');
 return html
  // The bridge and the Windows wording load before i18n.js and appearance.js read the system language and theme.
  .replace('<script src="compat.js','<script src="windows/i18n-windows.js?v=1"></script><script src="windows/'+bridge+'?v=1"></script><script src="compat.js')
  .replace(/(<link rel="stylesheet" href="style\.css[^>]*>)/,'$1<link rel="stylesheet" href="windows/desktop.css?v=1">')
  // desktop.js runs after the tool modules and before app.js (deferred scripts run in document order).
  .replace('<script src="app.js','<script src="windows/diagnostics.js?v=1" defer></script><script src="windows/desktop.js?v=1" defer></script><script src="app.js')
  .replace('<html>','<html class="platform-windows">');
}
files.set('index.html',Buffer.from(page('bridge-webview2.js')));
// preview.html: the same page with synthetic data instead of the Windows shell (browser preview and screenshots only).
files.set('preview.html',Buffer.from(page('mock-bridge.js')));
function list(dir,base=''){const r=[];if(!fs.existsSync(dir))return r;for(const e of fs.readdirSync(dir,{withFileTypes:true})){const rel=path.posix.join(base,e.name);if(e.isDirectory())r.push(...list(path.join(dir,e.name),rel));else r.push(rel);}return r;}
if(check){
 const have=new Set(list(out)),diff=[];
 for(const [rel,buf] of files){if(!have.has(rel))diff.push('missing '+rel);else if(!fs.readFileSync(path.join(out,rel)).equals(buf))diff.push('changed '+rel);have.delete(rel);}
 for(const rel of have)diff.push('extra '+rel);
 if(diff.length){console.error('windows/ui/app is out of date; run node windows/ui/build.cjs\n'+diff.join('\n'));process.exit(1);}
 console.log('WINDOWS_UI_UP_TO_DATE');
}else{
 fs.rmSync(out,{recursive:true,force:true});
 for(const [rel,buf] of files){const p=path.join(out,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,buf);}
 console.log('WINDOWS_UI_OK '+out+' ('+files.size+' files)');
}
