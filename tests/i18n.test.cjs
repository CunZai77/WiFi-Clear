// Interface language: catalogs, placeholders, fallback, device-language mapping and the stored choice.
const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const acorn=require('acorn');
const ROOT=path.join(__dirname,'..'),D=path.join(ROOT,'app/src/main/assets'),SRC=fs.readFileSync(D+'/i18n.js','utf8');
const LANGS=['zh-CN','zh-TW','en','ja','ko','tr','ru','de'];
let n=0;function t(name,f){f();n++;console.log('PASS '+name);}
const catalogs={};for(const l of LANGS){const f=D+'/i18n/'+l+'.js';if(fs.existsSync(f))catalogs[l]=require(f);}
const source=catalogs['zh-CN'],keys=Object.keys(source).sort();
// Placeholder names, including those inside plural branches ({count, plural, one {...}}).
const args=s=>[...new Set([...String(s).matchAll(/\{(\w+)(?=[,}])/g)].map(m=>m[1]))].sort().join(',');
// Load i18n.js in a sandbox that looks like the WebView (no document): saved choice, device languages, catalogs.
const STUB=Object.fromEntries(LANGS.map(l=>[l,{x:l}]));
function load({saved=null,langs=['en-US'],android=null,cats=STUB,failStore=false}={}){
 const store={};if(saved!==null)store.language=saved;const events=[],native=[];
 const sb={localStorage:{getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{if(failStore)throw Error('full');store[k]=v;}},navigator:{languages:langs,language:langs[0]},WifiI18nCatalogs:Object.assign({},cats),
  CustomEvent:class{constructor(type,init){this.type=type;this.detail=init&&init.detail;}},dispatchEvent:e=>events.push(e),addEventListener(){},console:{warn(){}}};
 if(android)sb.Android={systemLanguages:()=>android.join(','),applyLanguage:v=>native.push(v)};
 vm.runInNewContext(SRC,sb);return {api:sb.WifiI18n,store,events,native};
}

const SHIPPED=LANGS;
t('catalogs ship for '+SHIPPED.join(', '),()=>A.deepEqual(Object.keys(catalogs).sort(),SHIPPED.slice().sort()));
t('every catalog has exactly the same keys',()=>{for(const [l,c] of Object.entries(catalogs))A.deepEqual(Object.keys(c).sort(),keys,l);});
t('placeholders match the source for every key and language',()=>{const bad=[];for(const [l,c] of Object.entries(catalogs))for(const k of keys)if(args(c[k])!==args(source[k]))bad.push(l+' '+k+': '+args(source[k])+' ≠ '+args(c[k]));A.deepEqual(bad,[]);});
t('no empty translations',()=>{const bad=[];for(const [l,c] of Object.entries(catalogs))for(const k of keys)if(typeof c[k]!=='string'||!c[k].trim()&&source[k].trim())bad.push(l+' '+k);A.deepEqual(bad,[]);});
t('plural messages are well formed and keep an other form',()=>{const bad=[];for(const [l,c] of Object.entries(catalogs))for(const k of keys){const s=c[k];let depth=0;for(const ch of s){if(ch==='{')depth++;if(ch==='}')depth--;if(depth<0)break;}if(depth!==0)bad.push(l+' '+k+' braces');if(/\{\w+, plural,/.test(s)&&!/other \{/.test(s))bad.push(l+' '+k+' other');}A.deepEqual(bad,[]);});

// Every key the code asks for exists. Keys are found in T('…') calls, data-i18n attributes and the tool table.
function usedKeys(){
 const used=new Set();
 for(const f of fs.readdirSync(D).filter(f=>f.endsWith('.js')&&f!=='i18n.js')){
  const s=fs.readFileSync(D+'/'+f,'utf8');
  for(const m of s.matchAll(/\bT\('([\w.]+)'[,)]/g))used.add(m[1]);
  for(const m of s.matchAll(/\bI18N\.matcher\(\[([^\]]*)\]/g))for(const k of m[1].matchAll(/'([\w.]+)'/g))used.add(k[1]);
  for(const m of s.matchAll(/WifiI18n\.defaults\([^,]+,\{([^}]*)\}/g))for(const k of m[1].matchAll(/'([\w.]+)'/g))used.add(k[1]);
 }
 for(const m of fs.readFileSync(D+'/index.html','utf8').matchAll(/data-i18n(?:-aria|-title|-placeholder)?="([\w.]+)"/g))used.add(m[1]);
 for(const tool of require(D+'/professional.js').tools){if(!/^(Telnet|SSH|Tracert)$/.test(tool.title))A(tool.title.length);A(tool.category.length);A(tool.note.length);}
 return used;
}
t('every key used by the code exists in the source catalog',()=>{const missing=[...usedKeys()].filter(k=>!(k in source)&&!/^(native)\./.test(k));A.deepEqual(missing,[]);});

// Shipped interface code holds no Chinese text: it all lives in the catalogs.
const EXCEPTIONS={
 'i18n.js':/简体中文|繁體中文|日本語|한국어/g, // language names, each written in itself
 'video-tools.js':/摄像\[头機机\]\|攝像\[頭機\]\|攝影機/g // matches camera words in device host names; never displayed
};
t('no Chinese characters in shipped JS or HTML outside the catalogs',()=>{
 const bad=[];
 for(const f of fs.readdirSync(D).filter(f=>/\.(js|html)$/.test(f))){
  let s=fs.readFileSync(D+'/'+f,'utf8');if(EXCEPTIONS[f])s=s.replace(EXCEPTIONS[f],'');
  if(f.endsWith('.js'))s=s.replace(/^\s*\/\/.*$/gm,'');
  const m=s.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu);if(m)bad.push(f+': '+m.slice(0,5).join(' '));
 }
 A.deepEqual(bad,[]);
});
t('no full-width punctuation glued into code outside the catalogs',()=>{const bad=[];for(const f of fs.readdirSync(D).filter(f=>f.endsWith('.js')&&f!=='i18n.js')){const s=fs.readFileSync(D+'/'+f,'utf8').replace(/^\s*\/\/.*$/gm,'');const m=s.match(/[：（），；、。“”「」]/g);if(m)bad.push(f+': '+m.join(''));}A.deepEqual(bad,[]);});

t('fallback chain: active language, then English, then 简体',()=>{
 const cats={'zh-CN':{a:'甲',b:'乙',c:'丙'},en:{a:'A',b:'B'},de:{a:'Ä'}};
 const {api}=load({saved:'de',cats});
 A.equal(api.t('a'),'Ä');A.equal(api.t('b'),'B');A.equal(api.t('c'),'丙');
 A.equal(api.t('nowhere'),'','a missing key never shows the raw key');
});
t('device language mapping covers Chinese variants, regions and unsupported languages',()=>{
 const {api}=load();
 const cases={'zh-CN':'zh-CN','zh':'zh-CN','zh-Hans':'zh-CN','zh-SG':'zh-CN','zh-Hans-HK':'zh-CN','zh-TW':'zh-TW','zh-HK':'zh-TW','zh-MO':'zh-TW','zh-Hant':'zh-TW','zh-Hant-CN':'zh-TW','zh_TW':'zh-TW','en-GB':'en','en-US':'en','ja-JP':'ja','ko-KR':'ko','tr-TR':'tr','ru-RU':'ru','ru-UA':'ru','de-AT':'de','de-CH':'de','fr-FR':null,'pt-BR':null,'':null};
 for(const [tag,want] of Object.entries(cases))A.equal(api.resolve(tag),want,tag);
 A.equal(api.pick(['fr-FR']),'en','an unsupported language falls back to English, not Chinese');
 A.equal(api.pick(['fr-FR','de-DE','ja-JP']),'de','the first supported language in the device list wins');
 A.equal(api.pick([]),'en');
});
t('follow system resolves from the native language list before the WebView list',()=>{
 A.equal(load({langs:['en-US'],android:['zh-Hant-TW','en-US']}).api.language(),'zh-TW');
 A.equal(load({langs:['fr-FR']}).api.language(),'en');
 A.equal(load({langs:['zh-HK']}).api.language(),'zh-TW');
});
t('the stored value is the user choice, never the resolved language',()=>{
 const x=load({saved:'ru',langs:['ja-JP'],android:['ja-JP']});
 A.equal(x.api.choice(),'ru');A.equal(x.api.language(),'ru');
 A.equal(x.api.setChoice('system'),true);A.equal(x.store.language,'system');A.equal(x.api.language(),'ja');
 A.equal(x.native.at(-1),'system','the native side gets the choice too');
 A.equal(x.api.setChoice('de'),true);A.equal(x.store.language,'de');A.equal(x.api.language(),'de');
 A.equal(x.api.setChoice('xx'),false);A.equal(x.store.language,'de');
 A.equal(load({saved:'system',langs:['ko-KR']}).api.language(),'ko','a reload keeps following the system');
 A.equal(load({saved:'bogus',langs:['tr-TR']}).api.choice(),'system');
 A(x.events.some(e=>e.type==='language-change'&&e.detail.language==='de'));
});
t('storage failure still switches and reports',()=>{const x=load({failStore:true});x.api.setChoice('ko');A.equal(x.api.language(),'ko');A(x.events.some(e=>e.type==='language-storage-error'));});
t('named placeholders and Russian, English, Turkish and CJK plural forms',()=>{
 const {api}=load();
 const msg='{n, plural, one {# сеть} few {# сети} many {# сетей} other {# сети}}';
 A.deepEqual([1,2,5,11,21,22,25,1.5].map(v=>api.format(msg,{n:v},'ru')),['1 сеть','2 сети','5 сетей','11 сетей','21 сеть','22 сети','25 сетей','1.5 сети']);
 A.equal(api.format('{n, plural, one {# AP} other {# APs}} on {band}',{n:1,band:'5 GHz'},'en'),'1 AP on 5 GHz');
 A.equal(api.format('{n, plural, one {# AP} other {# APs}}',{n:3},'en'),'3 APs');
 A.equal(api.format('{n, plural, =0 {none} other {# x}}',{n:0},'de'),'none');
 A.equal(api.format('{n} 个热点',{n:3},'zh-CN'),'3 个热点');
 A.equal(api.format('{a}/{b}',{a:'x'},'en'),'x/{b}','a missing parameter stays visible in development');
});
t('dates follow the active language; zh-CN output is unchanged',()=>{const d=new Date(2026,11,1,9,41,5);const {api}=load({saved:'zh-CN'});A.equal(api.dateTime(d),d.toLocaleString('zh-CN'));A.equal(api.time(d,{hour12:false}),d.toLocaleTimeString('zh-CN',{hour12:false}));A.equal(load({saved:'de',langs:['de-AT']}).api.locale(),'de-AT');A.equal(load({saved:'de',langs:['en-US']}).api.locale(),'de-DE');});
t('untouched default form values follow a language change, edited ones stay',()=>{
 const cats={'zh-CN':{p:'默认项目'},en:{p:'Default project'}};
 const sb={localStorage:{getItem:()=>'zh-CN',setItem(){}},navigator:{languages:['zh-CN']},WifiI18nCatalogs:cats,CustomEvent:class{constructor(type,init){this.type=type;this.detail=init&&init.detail;}}};
 const listeners=[];sb.addEventListener=(type,f)=>listeners.push([type,f]);sb.dispatchEvent=e=>listeners.filter(l=>l[0]===e.type).forEach(l=>l[1](e));
 vm.runInNewContext(SRC,sb);const a=sb.WifiI18n.defaults({project:sb.WifiI18n.t('p')},{project:'p'}),b=sb.WifiI18n.defaults({project:'Lab 3'},{project:'p'});
 sb.WifiI18n.setChoice('en');A.equal(a.project,'Default project');A.equal(b.project,'Lab 3');
});
t('i18n runtime is ES5 so the old-WebView basic view can use it',()=>{acorn.parse(SRC,{ecmaVersion:5});for(const l of LANGS)if(catalogs[l])acorn.parse(fs.readFileSync(D+'/i18n/'+l+'.js','utf8'),{ecmaVersion:5});});
t('i18n loads before every other page script; the WebView allowlist serves it and each catalog',()=>{
 const html=fs.readFileSync(D+'/index.html','utf8'),java=fs.readFileSync(ROOT+'/app/src/main/java/cn/wificlear/app/MainActivity.java','utf8');
 const i=html.indexOf('src="i18n.js');A(i>0);for(const s of ['core.js','app.js','appearance.js'])A(i<html.indexOf('src="'+s),s);
 A(!/<html[^>]*lang=/.test(html),'lang is set from the active language at runtime');
 for(const f of ['/i18n.js',...LANGS.map(l=>'/i18n/'+l+'.js')])A(java.includes('"'+f+'"'),f);
});
// Native (Java) text: Android string resources, resolved with the same stored choice.
const NS=require('./native-strings.cjs'),JAVA=path.join(ROOT,'app/src/main/java/cn/wificlear/app');
const FOLDERS=['values','values-b+zh+Hant','values-de','values-ja','values-ko','values-ru','values-tr','values-zh'];
t('Android values folders all have the same string names',()=>{
 A.deepEqual(NS.folders(),FOLDERS);
 const names=Object.keys(NS.en()).sort();A(names.length>300);
 for(const f of FOLDERS){const r=NS.read(f);A.deepEqual(Object.keys(r).sort(),names,f);for(const k of names)A(r[k].trim(),f+' '+k+' is empty');}
});
t('native format arguments match the 简体 resources in every language',()=>{
 const zh=NS.zh(),args=v=>[...v.matchAll(/%(\d+)\$[sd]/g)].map(m=>m[0]).sort().join();
 for(const f of FOLDERS){const r=NS.read(f);for(const k of Object.keys(zh))A.equal(args(r[k]),args(zh[k]),f+' '+k);}
});
t('every R.string id used in Java exists, and no Chinese text is left in Java source',()=>{
 const en=NS.en();
 for(const file of fs.readdirSync(JAVA).filter(f=>f.endsWith('.java'))){
  const src=fs.readFileSync(path.join(JAVA,file),'utf8');
  for(const m of src.matchAll(/R\.string\.(\w+)/g))A(m[1] in en,file+': '+m[1]);
  const code=src.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
  A(!/[㐀-鿿！-～]/.test(code),file+' has Chinese text outside resources');
 }
});
t('app label: WiFi 明白 in Chinese, WiFi Clear elsewhere; the manifest uses the resource',()=>{
 for(const f of FOLDERS)A.equal(NS.read(f).app_name,f==='values-zh'||f==='values-b+zh+Hant'?'WiFi 明白':'WiFi Clear',f);
 A(fs.readFileSync(path.join(ROOT,'app/src/main/AndroidManifest.xml'),'utf8').includes('android:label="@string/app_name"'));
});
t('native stores the same choice values as the page and follows the system for "system"',()=>{
 const j=fs.readFileSync(path.join(JAVA,'L10n.java'),'utf8');
 A(j.includes('{"system","zh-CN","zh-TW","en","ja","ko","tr","ru","de"}'));A(j.includes('putString(KEY,value)'));A(j.includes('case "system": return null;'));
 const m=fs.readFileSync(path.join(JAVA,'MainActivity.java'),'utf8');A(m.includes('L10n.setChoice('));A(m.includes('L10n.systemLanguages()'));
});
t('a health check error is flagged by the native runner, not recognised from translated text',()=>{
 const j=fs.readFileSync(path.join(JAVA,'SuiteRunner.java'),'utf8'),ui=fs.readFileSync(D+'/suite-ui.js','utf8');
 A(j.includes('fail(L10n.s(R.string.test_error'));A(j.includes('.put("error",error)'));
 A(ui.includes('job.error=evt.error===true'));A(!ui.includes("startsWith(T('health.testError'))"));
});
t('bottom navigation uses its own short labels, while page titles keep the longer wording',()=>{
 const html=fs.readFileSync(D+'/index.html','utf8');
 for(const k of ['overview','channels','networks','tools']){
  A(html.includes('data-i18n="nav.tab.'+k+'"'),k);
  for(const l of LANGS){const v=catalogs[l]['nav.tab.'+k];A(v&&v.replace(/­/g,'').length<=12,l+' nav.tab.'+k+' '+v);}
 }
 A.equal(catalogs['zh-CN']['nav.tab.networks'],catalogs['zh-CN']['nav.networks']);
});
t('the top-bar title never wraps; the scan button drops its text but stays readable to screen readers',()=>{
 const css=fs.readFileSync(D+'/style.css','utf8'),app=fs.readFileSync(D+'/app.js','utf8');
 A(!/\.breadcrumb\{[^}]*white-space:normal/.test(css),'no rule lets the title wrap');
 A(css.includes('.breadcrumb{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'));
 const hide=css.match(/\.topbar\.scan-compact #scan-label\{([^}]*)\}/);A(hide,'compact rule');
 A(hide[1].includes('clip:rect(0 0 0 0)')&&!hide[1].includes('display:none')&&!hide[1].includes('visibility:hidden'),'label stays in the accessibility tree');
 A(app.includes('function fitTopbar()'));A(app.includes("addEventListener('resize',fitTopbar)"));
 A(app.includes("$('#page-subtitle').textContent=t[1];fitTopbar();"));A(app.includes("&&!demo;fitTopbar();"));
});
console.log(`I18N_TESTS_OK ${n}/${n}`);
