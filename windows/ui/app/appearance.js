'use strict';
// Persist the user's choice, not the resolved system color. Loaded before the page paints.
(function(global){
 const media=typeof global.matchMedia==='function'?global.matchMedia('(prefers-color-scheme: dark)'):null;
 const modes=['system','light','dark'];
 let mode='system',nativeDark=null;
 try{const saved=global.localStorage.getItem('theme');if(modes.includes(saved))mode=saved;}catch(e){}
 function systemDark(){
  try{if(global.Android&&typeof global.Android.isSystemDark==='function')return !!global.Android.isSystemDark();}catch(e){}
  return nativeDark===null?!!media?.matches:nativeDark;
 }
 function dark(){return mode==='dark'||(mode==='system'&&systemDark());}
 function apply(){
  const value=dark()?'dark':'light';
  global.document.documentElement.dataset.theme=value;
  global.document.documentElement.dataset.appearance=mode;
  try{if(global.Android&&typeof global.Android.applyAppearance==='function')global.Android.applyAppearance(mode);}catch(e){}
  global.dispatchEvent(new CustomEvent('appearance-change',{detail:{mode,theme:value}}));
 }
 function setMode(value){
  if(!modes.includes(value))return false;
  mode=value;try{global.localStorage.setItem('theme',mode);}catch(e){global.dispatchEvent(new CustomEvent('appearance-storage-error'));}
  apply();return true;
 }
 global.WifiAppearance={mode:()=>mode,dark,setMode,systemChanged(value){nativeDark=!!value;apply();}};
 if(media){if(media.addEventListener)media.addEventListener('change',apply);else if(media.addListener)media.addListener(apply);}
 apply();
})(window);
