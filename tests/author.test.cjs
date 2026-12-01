const L10N=require('./i18n-context.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/app.js'),'utf8');
const func=src.slice(src.indexOf('function settings(){'),src.indexOf('\nfunction toast',src.indexOf('function settings(){')));
let count=0;function test(name,f){f();count++;console.log('PASS '+name);}
function render(native,demo,theme='light'){let html='';vm.runInNewContext(func+';settings();',L10N.with({native,demo,WifiAppearance:{mode:()=>theme,dark:()=>theme==='dark'},window:{addEventListener(){}},document:{documentElement:{dataset:{theme}},addEventListener(){}},esc:s=>String(s),showSheet:s=>html=s}));return html;}
test('native settings show exact requested author once',()=>{const h=render(true,false);assert(h.includes('<h3>作者信息</h3><p>酷安：存在元老</p>'));assert.equal(h.split('酷安：存在元老').length-1,1);});
test('author appears in preview and dark mode',()=>{assert(render(false,true).includes('酷安：存在元老'));assert(render(true,false,'dark').includes('酷安：存在元老'));});
test('existing settings and version remain present',()=>{const h=render(true,false);for(const text of ['深色外观','跟随系统','扫描与权限','WiFi 明白 v1.1.5'])assert(h.includes(text));assert(h.indexOf('settings-author')>h.indexOf('扫描与权限'));});
test('author credit is plain text without invented profile link',()=>{const h=render(true,false).split('id="settings-author"')[1].split('<p>WiFi 明白')[0];assert(!h.includes('<a '));assert(!h.includes('http'));});
console.log(`AUTHOR_TESTS_OK ${count}/${count}`);
