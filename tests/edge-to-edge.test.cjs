// Edge to edge: the native window code is checked at source level (it cannot run without a device).
const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const J=path.join(__dirname,'../app/src/main/java/cn/wificlear/app'),read=f=>fs.readFileSync(path.join(J,f),'utf8');
const code=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
let n=0;function t(name,f){f();n++;console.log('PASS '+name);}
t('no activity asks the window for its insets controller: PhoneWindow throws before the decor is installed',()=>{
 for(const f of fs.readdirSync(J).filter(f=>f.endsWith('.java')))A(!/\.getInsetsController\(\)/.test(code(read(f))),f);
 const e=code(read('EdgeToEdge.java'));
 A(/getDecorView\(\)\.getWindowInsetsController\(\)|decor\.getWindowInsetsController\(\)/.test(e),'the controller comes from the decor view');
 for(const m of ['static void enable(','static void lightBars(']){const body=e.slice(e.indexOf(m),e.indexOf('\n    }',e.indexOf(m)));A(body.includes('getDecorView()'),m+' installs the decor first');}
});
t('every activity goes edge to edge and sets its bar icons',()=>{
 for(const f of ['MainActivity.java','SurveyActivity.java','CameraReviewActivity.java']){const s=code(read(f));A(s.includes('EdgeToEdge.enable(this)'),f);A(s.includes('EdgeToEdge.lightBars('),f);}
 const m=code(read('MainActivity.java'));A(!/setPadding\(i\.left,i\.top/.test(m),'the root is not padded by the bars any more');
});
t('the page gets the insets before its first paint, on every change and again when it has loaded',()=>{
 const m=code(read('MainActivity.java'));
 A(m.includes('indexWithInsets()'),'index.html is served with the insets');
 A(/onPageFinished\([^)]*\)\{[^}]*publishInsets\(\)/.test(m),'onPageFinished publishes them again');
 A(/setOnApplyWindowInsetsListener\([\s\S]*?publishInsets\(\)/.test(m),'every insets change is published');
 A(/loadPage\(\)\{if\([^)]*isDestroyed\(\)/.test(m),'the fallback load does nothing once the activity is destroyed');
});
console.log('EDGE_TO_EDGE_TESTS_OK '+n);
