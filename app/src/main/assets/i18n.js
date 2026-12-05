'use strict';
// Interface language. Loaded before every other script; the page calls WifiI18n.t(key, params).
// The stored value is the user's choice ('system' or a language code), never the resolved language.
// Catalogs are scripts in i18n/<lang>.js (the CSP blocks fetch). At startup only the active language,
// English and Simplified Chinese are loaded: lookups fall back active → en → zh-CN.
// Messages use named placeholders, {name}, and ICU-style plurals:
// {count, plural, one {# network} few {# сети} many {# сетей} other {# networks}}.
(function(root,factory){var api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiI18n=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
 var LANGS=['zh-CN','zh-TW','en','ja','ko','tr','ru','de'];
 // Each language written in itself, for the settings list. These are the only non-catalog strings in CJK.
 var NAMES={'zh-CN':'简体中文','zh-TW':'繁體中文',en:'English',ja:'日本語',ko:'한국어',tr:'Türkçe',ru:'Русский',de:'Deutsch'};
 var LOCALES={'zh-CN':'zh-CN','zh-TW':'zh-TW',en:'en-US',ja:'ja-JP',ko:'ko-KR',tr:'tr-TR',ru:'ru-RU',de:'de-DE'};
 var FALLBACK=['en','zh-CN'];
 var isNode=typeof module==='object'&&!!module.exports&&typeof document==='undefined';
 var catalogs=root.WifiI18nCatalogs||(root.WifiI18nCatalogs={});
 if(isNode)LANGS.forEach(function(lang){if(!catalogs[lang])try{catalogs[lang]=require('./i18n/'+lang+'.js');}catch(e){}});
 function has(o,k){return Object.prototype.hasOwnProperty.call(o,k);}
 function contains(list,v){return list.indexOf(v)>=0;}

 // Map one BCP 47 tag to a supported language, or null.
 function resolve(tag){
  if(typeof tag!=='string'||!tag)return null;
  var parts=tag.replace(/_/g,'-').toLowerCase().split('-'),lang=parts[0];
  if(lang==='zh'){
   if(contains(parts,'hant'))return 'zh-TW';
   if(contains(parts,'hans'))return 'zh-CN';
   return contains(parts,'tw')||contains(parts,'hk')||contains(parts,'mo')?'zh-TW':'zh-CN';
  }
  if(lang==='en'||lang==='ja'||lang==='ko'||lang==='tr'||lang==='ru'||lang==='de')return lang;
  return null;
 }
 // First supported language in the user's preference list; English when none is supported.
 function pick(tags){tags=tags||[];for(var i=0;i<tags.length;i++){var r=resolve(tags[i]);if(r)return r;}return 'en';}
 function systemTags(){
  try{if(root.Android&&typeof root.Android.systemLanguages==='function'){var v=String(root.Android.systemLanguages()||'');if(v)return v.split(',');}}catch(e){}
  if(isNode)return [process.env.WIFI_LANG||'zh-CN'];
  var n=root.navigator;return n?(n.languages&&n.languages.length?Array.prototype.slice.call(n.languages):[n.language]):[];
 }
 var choice='system';
 try{var saved=root.localStorage&&root.localStorage.getItem('language');if(saved==='system'||contains(LANGS,saved))choice=saved;}catch(e){}
 var active=choice==='system'?pick(systemTags()):choice;

 function chain(){var list=[active];FALLBACK.forEach(function(l){if(!contains(list,l))list.push(l);});return list;}
 function pluralCategory(lang,n){
  if(typeof n!=='number'||!isFinite(n))return 'other';
  var int=Math.floor(n)===n,abs=Math.abs(n);
  if(lang==='ru'){if(!int)return 'other';var d=abs%10,h=abs%100;if(d===1&&h!==11)return 'one';if(d>=2&&d<=4&&(h<12||h>14))return 'few';return 'many';}
  if(lang==='en'||lang==='de'||lang==='tr')return int&&abs===1?'one':'other';
  return 'other';
 }
 function closing(msg,start){var depth=0;for(var i=start;i<msg.length;i++){if(msg[i]==='{')depth++;else if(msg[i]==='}'&&--depth===0)return i;}return -1;}
 function branches(body){
  var out={},i=0;
  while(i<body.length){
   var m=/^\s*(=\d+|zero|one|two|few|many|other)\s*\{/.exec(body.slice(i));if(!m)break;
   var open=i+m[0].length-1,end=closing(body,open);if(end<0)break;
   out[m[1]]=body.slice(open+1,end);i=end+1;
  }
  return out;
 }
 function format(msg,params,lang){
  if(typeof msg!=='string')return '';
  var out='',i=0;
  while(i<msg.length){
   var c=msg[i];
   if(c!=='{'){out+=c;i++;continue;}
   var end=closing(msg,i);if(end<0){out+=msg.slice(i);break;}
   var inner=msg.slice(i+1,end),m=/^\s*(\w+)\s*(?:,\s*plural\s*,([\s\S]*))?$/.exec(inner);
   if(!m)out+=msg.slice(i,end+1);
   else if(m[2]===undefined)out+=has(params,m[1])?String(params[m[1]]):'{'+m[1]+'}';
   else{
    var n=Number(params[m[1]]),forms=branches(m[2]),cat=pluralCategory(lang,n);
    var text=forms['='+n]!==undefined?forms['='+n]:forms[cat]!==undefined?forms[cat]:forms.other||'';
    out+=format(text.replace(/#/g,String(params[m[1]])),params,lang);
   }
   i=end+1;
  }
  return out;
 }
 function lookup(key){var list=chain();for(var i=0;i<list.length;i++){var c=catalogs[list[i]];if(c&&has(c,key))return {lang:list[i],msg:c[key]};}return null;}
 function t(key,params){
  var hit=lookup(key);
  if(!hit){try{if(root.console)root.console.warn('i18n: missing key '+key);}catch(e){}return '';}
  return format(hit.msg,params||{},hit.lang);
 }
 function has_(key){return !!lookup(key);}

 // Dates and times follow the active language; the device's own regional variant is used when it is the same language.
 function locale(){
  if(active==='zh-CN'||active==='zh-TW')return LOCALES[active];
  var tags=systemTags();for(var i=0;i<tags.length;i++)if(resolve(tags[i])===active)return tags[i].replace(/_/g,'-');
  return LOCALES[active];
 }
 function dateTime(value,options){var d=value instanceof Date?value:new Date(value);try{return d.toLocaleString(locale(),options);}catch(e){return d.toLocaleString(LOCALES[active],options);}}
 function time(value,options){var d=value instanceof Date?value:new Date(value);try{return d.toLocaleTimeString(locale(),options);}catch(e){return d.toLocaleTimeString(LOCALES[active],options);}}

 var doc=root.document;
 var scriptVersion='1.2.0';
 function load(lang,done){
  if(catalogs[lang]||!doc){done();return;}
  var src='i18n/'+lang+'.js?v='+scriptVersion;
  if(doc.readyState==='loading'&&typeof doc.write==='function'&&!load.ready){doc.write('<script src="'+src+'"></script>');done();return;}
  var s=doc.createElement('script');s.src=src;s.onload=s.onerror=function(){done();};doc.head.appendChild(s);
 }
 // Static markup: data-i18n sets text, data-i18n-aria / data-i18n-title / data-i18n-placeholder set attributes.
 function translateDom(scope){
  if(!doc)return;var base=scope||doc;function each(sel,fn){Array.prototype.forEach.call(base.querySelectorAll(sel),fn);}
  each('[data-i18n]',function(e){e.textContent=t(e.getAttribute('data-i18n'));});
  each('[data-i18n-aria]',function(e){e.setAttribute('aria-label',t(e.getAttribute('data-i18n-aria')));});
  each('[data-i18n-title]',function(e){e.setAttribute('title',t(e.getAttribute('data-i18n-title')));});
  each('[data-i18n-placeholder]',function(e){e.setAttribute('placeholder',t(e.getAttribute('data-i18n-placeholder')));});
 }
 function setLang(){if(doc&&doc.documentElement)doc.documentElement.lang=active==='zh-CN'?'zh-CN':active==='zh-TW'?'zh-TW':active;}
 function apply(){
  setLang();translateDom();
  try{var ev;try{ev=new CustomEvent('language-change',{detail:{choice:choice,language:active}});}catch(x){ev=doc.createEvent('CustomEvent');ev.initCustomEvent('language-change',false,false,{choice:choice,language:active});}root.dispatchEvent(ev);}catch(e){}
 }
 function notifyNative(){try{if(root.Android&&typeof root.Android.applyLanguage==='function')root.Android.applyLanguage(choice);}catch(e){}}
 function switchTo(lang){load(lang,function(){if(!catalogs[lang])lang='en';active=lang;apply();});}
 function setChoice(value){
  if(value!=='system'&&!contains(LANGS,value))return false;
  choice=value;
  try{root.localStorage.setItem('language',choice);}catch(e){try{root.dispatchEvent(new CustomEvent('language-storage-error'));}catch(x){}}
  notifyNative();
  switchTo(choice==='system'?pick(systemTags()):choice);
  return true;
 }
 // Default form values in the active language. A field the user has not edited (still equal to the previous
 // default) follows a language change; edited fields are left alone. after() runs once the fields are updated.
 function defaults(target,map,after){
  var last={};Object.keys(map).forEach(function(k){last[k]=t(map[k]);});
  if(root.addEventListener)root.addEventListener('language-change',function(){var old={};Object.keys(map).forEach(function(k){var next=t(map[k]);old[k]=last[k];if(target[k]===last[k])target[k]=next;last[k]=next;});if(after)after(old);});
  return target;
 }
 // Recognise rendered messages, e.g. to style "not available" values: a test that matches any of these keys in the
 // active language, placeholders acting as wildcards. prefix=true anchors at the start of the value.
 function escapeRe(v){return v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
 function matcher(keys,prefix){
  var cache={};
  return function(value){
   if(!cache[active]){var parts=[];keys.forEach(function(k){var hit=lookup(k);if(hit)parts.push(escapeRe(hit.msg).replace(/\\\{\w+\\\}/g,'[\\s\\S]*?'));});cache[active]=parts.length?new RegExp((prefix?'^':'')+'(?:'+parts.join('|')+')'):/(?!)/;}
   return cache[active].test(String(value));
  };
 }
 // Called by the app when the device language changes while "follow system" is selected.
 function systemChanged(){if(choice!=='system')return;var next=pick(systemTags());if(next!==active)switchTo(next);}

 if(doc){
  chain().forEach(function(lang){load(lang,function(){});});
  load.ready=true;
  setLang();
  notifyNative();
  if(root.addEventListener)root.addEventListener('languagechange',systemChanged);
 }
 return {t:t,has:has_,format:format,resolve:resolve,pick:pick,languages:LANGS.slice(),names:NAMES,choice:function(){return choice;},language:function(){return active;},locale:locale,dateTime:dateTime,time:time,setChoice:setChoice,systemChanged:systemChanged,translateDom:translateDom,defaults:defaults,matcher:matcher,pluralCategory:pluralCategory,catalogs:catalogs};
});
