// Manufacturer wording for the details sheet.
// The registry line comes from the offline IEEE table (OuiTable.java on the phone): it names the holder of the address
// block, usually the maker of the radio, module or board, never the device model. This module adds three things around it:
// - a local name for well-known registry holders (普联（TP-Link）, 中兴, 烽火 …), shown above the registered name;
// - for locally administered addresses, which no registry assigns, a pointer to another BSSID in the same scan that is
//   very likely the same radio ("可能与 X 同一设备");
// - a separate, clearly labelled guess from the network name (default SSID prefixes such as ZTE_, CMCC-, CPE-). The guess
//   is never merged into the registry line.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiVendors=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';const I18N=typeof WifiI18n!=='undefined'?WifiI18n:require('./i18n.js'),T=I18N.t;

// Registry name → catalog key (vendor.<key>). First match wins; patterns follow the names as the IEEE registry spells them.
const ALIASES=[
 [/\btp-?link\b/i,'tplink'],[/mercury communication technologies/i,'mercury'],[/^shenzhen fast technologies/i,'fast'],
 [/xiaomi/i,'xiaomi'],[/^honor device/i,'honor'],[/huawei/i,'huawei'],[/\bh3c\b/i,'h3c'],[/^(?:ruijie networks|shanghai ruijie)/i,'ruijie'],
 [/tenda technology/i,'tenda'],[/\bzte\b/i,'zte'],[/fiberhome/i,'fiberhome'],[/skyworth/i,'skyworth'],[/tozed kangwei/i,'tozed'],
 [/quectel/i,'quectel'],[/fibocom/i,'fibocom'],[/unisoc|spreadtrum/i,'unisoc'],[/mediatek/i,'mediatek'],[/qualcomm/i,'qualcomm'],
 [/realtek/i,'realtek'],[/^china mobile io\s?t/i,'cmiot'],[/^china mobile/i,'cmcc'],[/^china telecom/i,'ctcc'],[/^tianyi telecom terminals/i,'ctcc'],
 [/^sichuan tianyi comheart/i,'tianyi'],[/china unicom|unicom vsens/i,'cucc'],[/gongjin electronics/i,'gongjin'],[/youhua technology/i,'youhua'],
 [/zowee/i,'zowee'],[/changhong/i,'changhong'],[/jiuzhou/i,'jiuzhou'],[/meig smart/i,'meig'],[/hisense/i,'hisense'],
 [/oppo mobile|oppo digital/i,'oppo'],[/^vivo mobile/i,'vivo'],[/^oneplus/i,'oneplus'],[/^realme/i,'realme'],[/^lenovo/i,'lenovo'],
 [/^apple\b/i,'apple'],[/^samsung elec/i,'samsung'],[/^asustek/i,'asus'],[/^netgear/i,'netgear'],[/^d-link/i,'dlink'],[/hikvision/i,'hikvision'],
 [/zhejiang dahua/i,'dahua'],[/^espressif/i,'espressif'],[/^allwinner/i,'allwinner'],[/rockchip/i,'rockchip'],[/^amlogic/i,'amlogic'],
 [/^asr microelectronics/i,'asr'],[/^broadcom/i,'broadcom'],[/^wingtech/i,'wingtech'],[/longcheer/i,'longcheer'],[/^(?:shanghai )?huaqin/i,'huaqin'],
 [/^nokia shanghai bell|^alcatel-lucent shanghai bell/i,'shanghaibell'],[/^phicomm/i,'phicomm'],[/^ikuai/i,'ikuai'],[/^gl technologies/i,'glinet']];

// Default network names → a likely brand, operator or device type. Only a guess: anyone can rename a network.
const SSID_PATTERNS=[
 [/^ZTE/i,'zte'],[/^CMCC/i,'cmcc'],[/^ChinaNet/i,'ctcc'],[/^(?:CU[_-]|ChinaUnicom)/i,'cucc'],[/^VN0\d\d/i,'cuvn'],
 [/^FiberHome/i,'fiberhome'],[/^HUAWEI/i,'huawei'],[/^HONOR/i,'honor'],[/^TP-?LINK/i,'tplink'],[/^MERCURY/i,'mercury'],[/^FAST[_-]/i,'fast'],
 [/^Tenda/i,'tenda'],[/^(?:Xiaomi|Redmi)/i,'xiaomi'],[/^H3C/i,'h3c'],[/^@?Ruijie/i,'ruijie'],[/^Skyworth/i,'skyworth'],[/^iKuai/i,'ikuai'],
 [/^GL-/i,'glinet'],[/^PHICOMM/i,'phicomm'],[/^ASUS/i,'asus'],[/^NETGEAR/i,'netgear'],[/^D-?Link/i,'dlink'],
 [/^(?:CPE|5G[_-]?CPE|4G[_-]?CPE)(?:[-_ ]|$)/i,'genericCpe'],[/^(?:MIFI|4G-UFI|UFI)(?:[-_ ]|$)/i,'genericMifi']];

function aliasKey(name){const hit=ALIASES.find(([re])=>re.test(String(name||'')));return hit?hit[1]:null;}
function bytes(mac){const h=String(mac||'').replace(/[:.\-]/g,'');return /^[0-9a-f]{12}$/i.test(h)?h.match(/../g).map(x=>parseInt(x,16)):null;}
function isLocal(mac){const b=bytes(mac);return !!b&&!(b[0]&1)&&!!(b[0]&2);}
// A locally administered BSSID next to a registered one is usually the same radio: an extra SSID, a mesh backhaul or a
// hotspot interface. Two patterns are accepted: (a) the first octet differs only in the local bit and the first four
// octets otherwise agree (only the last two octets differ); (b) octets two to five agree exactly, as with chips that
// put a BSS index into the first octet next to the local bit.
function sibling(n,networks){
 const b=bytes(n&&n.bssid);if(!b||!isLocal(n.bssid))return null;let best=null,dist=Infinity;
 for(const o of networks||[]){
  const c=bytes(o&&o.bssid);if(!c||o.bssid.toLowerCase()===n.bssid.toLowerCase()||(c[0]&3)||!o.manufacturer)continue;
  const a=(b[0]&~2)===c[0]&&b[1]===c[1]&&b[2]===c[2]&&b[3]===c[3],d=b[1]===c[1]&&b[2]===c[2]&&b[3]===c[3]&&b[4]===c[4];
  if(!a&&!d)continue;
  const gap=Math.abs((b[4]*256+b[5])-(c[4]*256+c[5]));if(gap<dist){dist=gap;best=o;}
 }
 return best;
}
function guessKey(ssid){const s=String(ssid||'').trim();if(!s)return null;const hit=SSID_PATTERNS.find(([re])=>re.test(s));return hit?hit[1]:null;}
// The registered name with its local name above it, and the block size for MA-M / MA-S blocks.
function registryText(name,registry,prefix){
 if(name==='Private')return T('details.vendorPrivate');
 const key=aliasKey(name),alias=key?T('vendor.'+key):'';
 const block=(registry==='MA-M'||registry==='MA-S')&&prefix?`\nIEEE ${registry} ${String(prefix).replace(/(..)(?=.)/g,'$1-')}`:'';
 return (alias&&alias.toLowerCase()!==String(name).toLowerCase()?alias+'\n':'')+name+block;
}
// {vendor, guess}: vendor is the registry line; guess is the separate name-based line, or null.
function describe(n,networks){
 n=n||{};let vendor;
 const kind=n.addressKind||(bytes(n.bssid)?(bytes(n.bssid)[0]&1?'multicast':isLocal(n.bssid)?'local':'global'):'');
 if(n.manufacturer)vendor=registryText(n.manufacturer,n.registry,n.registryPrefix);
 else if(kind==='local'){const s=sibling(n,networks);vendor=T('details.vendorLocal')+(s?'\n'+T('details.vendorSameDevice',{vendor:registryText(s.manufacturer).split('\n')[0],bssid:s.bssid}):'');}
 else if(kind==='multicast')vendor=T('mac.multicast');
 else if(kind==='global')vendor=T('details.vendorUnlisted');
 else vendor=null;
 const g=guessKey(n.ssid);
 return {vendor,kind,guess:g?T('vendor.'+g):null,guessKey:g};
}
return {aliasKey,guessKey,isLocal,sibling,describe,registryText,ALIASES,SSID_PATTERNS};
});
