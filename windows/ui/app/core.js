(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WifiCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';const I18N=typeof WifiI18n!=='undefined'?WifiI18n:require('./i18n.js'),T=I18N.t;
  const validRssi = r => Number.isFinite(r) && r >= -110 && r <= -10;
  function quality(rssi) {
    if (!validRssi(rssi)) return {label:T('common.pending'),tone:'muted',hint:T('overview.connectToSee'),percent:0};
    if(rssi >= -50) return {label:T('tier.veryStrong'),tone:'green',hint:T('core.hint.veryStrong'),percent:100};
    if(rssi >= -60) return {label:T('tier.good'),tone:'green',hint:T('core.hint.good'),percent:80};
    if(rssi >= -70) return {label:T('tier.fair'),tone:'amber',hint:T('core.hint.fair'),percent:58};
    if(rssi >= -80) return {label:T('tier.weak'),tone:'amber',hint:T('core.hint.weak'),percent:34};
    return {label:T('tier.veryWeak'),tone:'red',hint:T('core.hint.veryWeak'),percent:12};
  }
  function band(f) { return f >= 5925 && f <= 7125 ? '6' : f >= 4900 && f < 5925 ? '5' : f >= 2400 && f < 2500 ? '2.4' : null; }
  function channel(f) {
    if(f === 2484) return 14;
    if(f >= 2412 && f <= 2472 && (f-2407)%5===0) return (f-2407)/5;
    if(f === 5935) return 2;
    if(f >= 5955 && f <= 7115 && (f-5950)%5===0) return (f-5950)/5;
    if(f >= 5000 && f < 5925 && f%5===0) return (f-5000)/5;
    if(f >= 4910 && f <= 4980 && f%5===0) return (f-4000)/5;
    return null;
  }
  function freq(ch,b) {return b==='2.4' ? ch===14?2484:2407+5*ch : b==='6'?ch===2?5935:5950+5*ch : 5000+5*ch;}
  function security(cap='') {
    if(/SAE/.test(cap)&&/PSK/.test(cap)) return 'WPA2 / WPA3';
    if(/SAE/.test(cap)) return 'WPA3';
    if(/OWE/.test(cap)) return T('core.enhancedOpen');
    if(/EAP/.test(cap)) return T('core.enterprise');
    if(/WPA2|RSN/.test(cap)) return 'WPA2';
    if(/WPA/.test(cap)) return 'WPA';
    if(/WEP/.test(cap)) return T('core.wepOld');
    return T('core.open');
  }
  function validMac(value) {
    const s=String(value||'').toLowerCase();
    return /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(s) &&
      !['00:00:00:00:00:00','02:00:00:00:00:00','ff:ff:ff:ff:ff:ff'].includes(s) && !(parseInt(s.slice(0,2),16)&1);
  }
  // Android may report primary 80/160 MHz in center0 and the full 160/320 in center1.
  // Read operation IEs first, while retaining the raw fields for diagnostic exports.
  function geometry(n={}) {
    const b=band(n.frequency),out={width:n.width,center0:n.center0,center1:n.center1,source:T('core.systemScan')};
    const get=(id,ext)=>{const h=(n.ies||[]).find(e=>e.id===id&&(ext===undefined||e.ext===ext))?.hex;return typeof h==='string'&&/^(?:[0-9a-f]{2})+$/i.test(h)?h.match(/../g).map(x=>parseInt(x,16)):[];};
    const cf=ch=>ch>0&&b?freq(ch,b):null;
    const apply=(w,c0,c1,source,bitmap=null)=>{
      const center=(w===160||w===320)&&c1?c1:c0;
      if(!w||!center||band(center)!==b||(b==='2.4'&&w>40)||(b==='5'&&w===320)||Math.abs(n.frequency-center)>(w===8080?40:w/2)-10)return false;
      if([160,320].includes(w)&&c1&&Math.abs(c1-c0)!==w/4)return false;
      Object.assign(out,{width:w,center0:c0,center1:c1,source,disabledBitmap:bitmap});return true;
    };
    const eht=get(255,106);
    if(eht.length>=8&&(eht[0]&1)&&(!(eht[0]&2)||eht.length>=10)){
      const w=[20,40,80,160,320][eht[5]&7];
      if(w&&(!(w>=160)||eht[7]>0)&&apply(w,cf(eht[6]),cf(eht[7]),'EHT Operation',eht[0]&2?eht[8]|eht[9]<<8:0))return out;
    }
    const he=get(255,36);
    if(b==='6'&&he.length>=6&&(he[2]&2)){
      const p=6+(he[1]&64?3:0)+(he[1]&128?1:0);
      if(he.length>=p+5){const code=he[p+1]&3,w=code===3?(Math.abs(he[p+2]-he[p+3])===8?160:8080):[20,40,80][code];if(apply(w,cf(he[p+2]),cf(he[p+3]),'HE Operation'))return out;}
    }
    const vht=get(192);
    if(vht.length>=5&&vht[0]>0){const w=vht[0]===1?(vht[2]===0?80:Math.abs(vht[2]-vht[1])===8?160:8080):vht[0]===2?160:vht[0]===3?8080:null;if(apply(w,cf(vht[1]),vht[0]===2?null:cf(vht[2]),'VHT Operation'))return out;}
    const ht=get(61);
    if(!out.width&&ht.length>=22){const offset=ht[1]&3,w=(ht[1]&4)&&[1,3].includes(offset)?40:20;apply(w,n.frequency+(w===40?(offset===1?10:-10):0),null,'HT Operation');}
    return out;
  }
  function spans(n) {
    const g=geometry(n),width = g.width || 20;
    if(width===8080) return [g.center0 || n.frequency,g.center1].filter(c=>c>0).map(c=>[c-40,c+40]);
    let c = g.center0 > 0 ? g.center0 : n.frequency;
    if([160,320].includes(width)&&g.center1>0&&Math.abs(g.center1-c)===width/4)c=g.center1;
    if(!Number.isFinite(c)||c<=0)return [];
    // A primary-80 center without the full-160 center is ambiguous, not a 28..56 channel block.
    if(width===160&&band(n.frequency)==='5'&&![5250,5570,5815].includes(c))return [];
    return [[c-width/2,c+width/2]];
  }
  function overlapScore(f, networks, excludeBssid) {
    return networks.reduce((total,n)=>{
      if(n.bssid===excludeBssid || !validRssi(n.rssi))return total;
      const overlap=spans(n).reduce((sum,[lo,hi])=>sum+Math.max(0,Math.min(f+10,hi)-Math.max(f-10,lo)),0)/20;
      return total+overlap*Math.pow(10,(n.rssi+50)/20);
    },0);
  }
  function recommendations(networks,b,excludeBssid,currentFrequency) {
    // 2.4 GHz compares conventional 20 MHz options. Others compare observed primary channels only.
    const known=networks.filter(n=>band(n.frequency)===b && n.ageMs < 120000 && validRssi(n.rssi) && spans(n).length);
    if(!known.length)return [];
    const channels=b==='2.4'?[1,6,11]:[...new Set(known.map(n=>channel(n.frequency)).filter(n=>n!==null))];
    const currentChannel=band(currentFrequency)===b?channel(currentFrequency):null;
    return channels.map(ch=>{
      const f=freq(ch,b),overlapping=known.filter(n=>n.bssid!==excludeBssid&&validRssi(n.rssi)&&spans(n).some(([lo,hi])=>Math.min(f+10,hi)>Math.max(f-10,lo)));
      const strongestRssi=overlapping.length?Math.max(...overlapping.map(n=>n.rssi)):null;
      return {channel:ch,score:overlapScore(f,known,excludeBssid),neighborCount:overlapping.length,strongCount:overlapping.filter(n=>n.rssi>=-67).length,strongestRssi};
    }).sort((a,b)=>a.score-b.score||Number(b.channel===currentChannel)-Number(a.channel===currentChannel)||a.channel-b.channel);
  }
  function standard(n) {return ({1:T('core.legacyWifi'),4:'Wi-Fi 4',5:'Wi-Fi 5',6:'Wi-Fi 6',7:'WiGig',8:'Wi-Fi 7'})[n] || T('core.notProvided');}
  function escape(s) {return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  // The dark console every tool page opens with: its main result, a status tag and up to three figures.
  // tone: 'good' (default), 'warn', 'bad' or 'idle' (nothing to show yet). Values arrive escaped.
  // A console lead split at " · " into segments that wrap as wholes (style.css .seg).
  function segments(s) {return String(s).split(' · ').map(x=>`<span class="seg">${x}</span>`).join(' · ');}
  function consoleHtml(o) {
    const figs=(o.figs||[]).filter(Boolean).slice(0,3),has=o.value!==undefined&&o.value!==null&&o.value!=='';
    return `<section class="dark-console tool-console${o.tone&&o.tone!=='good'?' is-'+o.tone:''}"${o.aria?` aria-label="${o.aria}"`:''}><div class="console-head${has?'':' is-top'}"><div class="console-read"><span class="console-label">${segments(o.label||'')}</span>${has?`<div class="console-value"><b class="${o.text?'is-text':''}">${o.value}</b>${o.unit?`<span>${o.unit}</span>`:''}</div>`:''}</div>${o.tag?`<span class="tag console-tag">${o.tag}</span>`:''}</div>${figs.length?`<div class="console-figs n${figs.length}${figs.some(f=>String(f[0]).replace(/<[^>]*>/g,'').length>9)?' is-long':''}">${figs.map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>`:''}${o.note?`<p class="console-note">${o.note}</p>`:''}</section>`;
  }
  return {validRssi,validMac,geometry,quality,band,channel,freq,security,spans,overlapScore,recommendations,standard,escape,console:consoleHtml,segments};
});
