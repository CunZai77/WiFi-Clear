// Assemble the browser preview: copy the real app assets, inject the mock Android bridge, add a gallery page.
// Usage: node tools/preview/build.cjs [output-dir]   (default: build/preview, which git ignores)
// Dev-only. Nothing here is packaged into the APK; build.py and build_compat.cjs only read app/src/main/assets.
'use strict';
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'../..'),assets=path.join(root,'app/src/main/assets');
const out=path.resolve(process.argv[2]||path.join(root,'build/preview')),app=path.join(out,'app');
function copyTree(from,to){fs.mkdirSync(to,{recursive:true});for(const e of fs.readdirSync(from,{withFileTypes:true})){const a=path.join(from,e.name),b=path.join(to,e.name);if(e.isDirectory())copyTree(a,b);else fs.copyFileSync(a,b);}}
fs.rmSync(app,{recursive:true,force:true});
copyTree(assets,app);
const indexPath=path.join(app,'index.html');let html=fs.readFileSync(indexPath,'utf8');
const marker='<script src="compat.js';
if(!html.includes(marker))throw new Error('index.html changed: cannot find compat.js script tag');
// The page's CSP blocks fetch/XHR, so the bridge gets the manufacturer table (the same oui.tsv the phone reads) as a script.
html=html.replace(marker,'<script src="preview-oui.js"></script><script src="preview-bridge.js"></script>'+marker);
fs.writeFileSync(path.join(app,'preview-oui.js'),'window.__PREVIEW_OUI='+JSON.stringify(fs.readFileSync(path.join(assets,'oui.tsv'),'utf8'))+';\n');
fs.writeFileSync(indexPath,html);
fs.copyFileSync(path.join(__dirname,'bridge.js'),path.join(app,'preview-bridge.js'));
fs.copyFileSync(path.join(__dirname,'gallery.html'),path.join(out,'index.html'));
console.log('PREVIEW_OK '+out);
