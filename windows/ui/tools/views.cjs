// The reference views: every page, tool, sheet and state, at four window sizes, light and dark.
'use strict';
const SIZES=[['1920x1080',1920,1080],['1280x800',1280,800],['720x900',720,900],['480x860',480,860]];
const TOOLS=['survey','discovery','cameras','attenuation','aptest','speedtest','storage','focal','bandwidth','wifiview','health','acceptance','coverage','interference','publicip','mac','poe','bridge','subnet','ping','telnet','ssh','trace','ports'];
const RUN=['ping','health','subnet','speedtest','discovery','cameras','poe','trace','ssh','ports','bridge','bandwidth','storage','focal'];
const open=sel=>`(()=>{const b=document.querySelector(${JSON.stringify(sel)});if(!b)throw Error('missing ${sel.replace(/'/g,'')}');b.click();})()`;
function pages(){
 const p=[
  ['Overview','overview',''],
  ['Overview · fair signal','overview-fair','&signal=fair'],
  ['Overview · weak signal','overview-weak','&signal=weak'],
  ['Nearby Wi-Fi','networks','&page=networks&noside=1'],
  ['Nearby Wi-Fi · details','network-details','&page=networks&sheet=details&bssid=0a:41:9d:22:05:11'],
  ['Nearby Wi-Fi · 5 GHz, by name','networks-5ghz-name','&page=networks&filter=5&sort=name&noside=1'],
  ['Nearby Wi-Fi · search','networks-search','&page=networks&q=lab&noside=1'],
  ['Channels · 2.4 GHz','channels-24','&page=channels&band=2.4'],
  ['Channels · 5 GHz','channels-5','&page=channels&band=5'],
  ['Channels · 6 GHz','channels-6','&page=channels&band=6'],
  ['Toolbox','toolbox','&page=professional&history=1'],
  ['Tool history','tool-history','&page=professional&history=1',open('.tool-history-button')],
  ['Report centre','reports','&page=professional',open('[data-pro-action="reports-center"]')],
  ['Roaming test','roaming','&page=roaming'],
  ['Glossary','glossary','&page=learn'],
  ['Settings and about','settings','&sheet=settings'],
  ['Export report','export','&sheet=export'],
  ['Glossary entry (sheet)','help','&sheet=help']];
 for(const t of TOOLS)p.push(['Tool · '+t,'tool-'+t,'&page=professional&tool='+t+(RUN.includes(t)?'&run=1':'')]);
 return p;
}
const STATES=[['loading','Loading'],['noadapter','No wireless adapter'],['radiooff','Wi-Fi radio off'],['denied','Location permission denied'],['disconnected','Not connected'],['cached','Scan from cache'],['empty','Empty list'],['error','Read error']];
const STATE_PAGES=[['overview',''],['networks','&page=networks&noside=1'],['channels','&page=channels&band=5'],['toolbox','&page=professional']];
function views(){
 const v=[];
 for(const [size,w,h] of SIZES)for(const theme of ['light','dark']){
  for(const [title,name,extra,act] of pages())v.push({group:'page',title,size,theme,w,h,q:`lang=zh-CN&theme=${theme}${extra}`,act,file:`${size}/${theme}/${name}.png`});
  for(const [state,label] of STATES)for(const [pg,extra] of STATE_PAGES)v.push({group:'state',state,title:label+' · '+pg,size,theme,w,h,q:`lang=zh-CN&theme=${theme}&state=${state}${extra}`,file:`${size}/${theme}/state-${state}-${pg}.png`});
 }
 // Long English text at the two extreme widths.
 for(const [size,w,h] of [SIZES[1],SIZES[3]])for(const [title,name,extra,act] of pages().filter(p=>/^(overview|networks|network-details|channels-5|toolbox|settings|tool-ping|tool-speedtest|tool-subnet|roaming)$/.test(p[1])))
  v.push({group:'english',title:title+' · English',size,theme:'light',w,h,q:`lang=en&theme=light${extra}`,act,file:`en/${size}/${name}.png`});
 // High DPI: the same CSS pixels at 150% and 200%.
 for(const dpr of [1.5,2])for(const [title,name,extra] of pages().filter(p=>/^(overview|networks|channels-5|toolbox|tool-ping)$/.test(p[1])))
  v.push({group:'dpi',title:title+' · '+dpr*100+'%',size:'1280x800',theme:'light',w:1280,h:800,dpr,q:`lang=zh-CN&theme=light${extra}`,file:`dpi/${dpr*100}/${name}.png`});
 // Whole pages (scrolled content included), light, at the two layouts.
 for(const [size,w,h] of [SIZES[1],SIZES[3]])for(const [title,name,extra,act] of pages())
  v.push({group:'full',title:title+' · whole page',size,theme:'light',w,h,q:`lang=zh-CN&theme=light${extra}`,act,full:true,file:`full/${size}/${name}.png`});
 return v;
}
module.exports={views,SIZES,TOOLS,STATES};
