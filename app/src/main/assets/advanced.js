(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./core.js'):root.WifiCore);if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiAdvanced=api;})(typeof globalThis!=='undefined'?globalThis:this,function(C){
'use strict';const I18N=typeof WifiI18n!=='undefined'?WifiI18n:require('./i18n.js'),T=I18N.t;
// IE payloads exclude Element ID, Length and Extension ID (Android InformationElement contract).
const bytes=hex=>typeof hex==='string'&&/^(?:[0-9a-f]{2})*$/i.test(hex)?(hex.match(/../g)||[]).map(pair=>parseInt(pair,16)):[];
const u16=(b,i)=>i+2<=b.length?b[i]|b[i+1]<<8:null;
const mac=b=>b.map(v=>v.toString(16).padStart(2,'0')).join(':');
const unique=a=>[...new Set(a)].sort((a,b)=>a-b);
function range(a){if(!a.length)return T('adv.notDeclared');const parts=[];let start=a[0],end=start;for(const n of a.slice(1)){if(n===end+1)end=n;else{parts.push(start===end?''+start:start+'–'+end);start=end=n;}}parts.push(start===end?''+start:start+'–'+end);return parts.join(T('fmt.listSep'));}
function mcsMap(b,o,max){const v=u16(b,o);if(v===null)return null;let a=[];for(let i=0;i<8;i++){let code=(v>>>(i*2))&3;if(code!==3)a.push({nss:i+1,mcs:max[code]});}return a;}
function parseRsn(b){
 if(b.length<8||u16(b,0)!==1)return {};
 let i=6,count=u16(b,i);if(count===null)return {};i+=2+4*count;
 count=u16(b,i);if(count===null)return {};i+=2;
 if(i+4*count>b.length)return {};
 let akms=[];for(let k=0;k<count;k++){if(b[i]===0&&b[i+1]===15&&b[i+2]===172)akms.push(b[i+3]);i+=4;}
 let flags=u16(b,i);return {akms,pmf:flags===null?null:flags&64?T('adv.required'):flags&128?T('adv.supportedOptional'):T('adv.notDeclaredSupported')};
}
function parseMlo(b){
 if(b.length<9||(u16(b,0)&7)!==0)return null;
 const flags=u16(b,0),len=b[2],end=2+len;if(len<7||end>b.length)return null;
 let p=9,out={address:mac(b.slice(3,9)),links:[],modes:null,maxLinks:null};
 if(!C.validMac(out.address))return null;
 const take=(flag,n)=>{if(!(flags&flag))return null;if(p+n>end)throw Error('truncated common info');const v=b.slice(p,p+n);p+=n;return v;};
 try{
 const id=take(0x10,1);if(id)out.linkId=id[0]&15;
 take(0x20,1);take(0x40,2);
 const eml=take(0x80,2);if(eml){const v=u16(eml,0);out.modes=[];if(v&1)out.modes.push(T('adv.emlsr'));if(v&128)out.modes.push(T('adv.emlmr'));}
 const cap=take(0x100,2);if(cap)out.maxLinks=(u16(cap,0)&15)+1;
 }catch(e){return null;}
 // Per-STA profiles: bounded by each sub-element length and STA Info Length.
 p=end;while(p+2<=b.length){const id=b[p],size=b[p+1],stop=p+2+size;if(stop>b.length)break;
 if(id===0&&size>=3){const ctrl=u16(b,p+2),infoLen=b[p+4];if(infoLen>=1&&p+4+infoLen<=stop&&(ctrl&32)&&infoLen>=7)out.links.push({id:ctrl&15,bssid:mac(b.slice(p+5,p+11)),source:T('adv.apBroadcast')});}
 p=stop;}
 out.links=out.links.filter(l=>C.validMac(l.bssid));return out;
}
// EIRP envelope limits are advertised bounds, never instantaneous transmit power.
function parseTpe(b){
 if(b.length<2)return null;const count=b[0]&7,type=(b[0]>>3)&7,category=b[0]>>6;
 if(![0,2].includes(type)||category>1||count>3||b.length<count+2)return null;
 const size=count===3&&b.length>=6?5:count+1;
 return {type,category,source:'TPE',limits:b.slice(1,1+size).map((v,i)=>({width:20*2**i,dbm:v===127?null:(v>127?v-256:v)/2,unconstrained:v===127}))};
}
function analyze(n={}){
 const ies=(n.ies||[]).map(e=>({...e,b:bytes(e.hex)}));const get=(id,ext)=>ies.find(e=>e.id===id&&(ext===undefined||e.ext===ext))?.b;
 const a={basic:[],additional:[],profiles:[],technologies:[],mcs:{},maxWidth:null,maxNss:null,mu:null,bssColor:null,txPower:null,txPowerSource:null,powerLimits:ies.filter(e=>e.id===195).map(e=>parseTpe(e.b)).filter(Boolean),btm:null,ft:null,rm:null,pmf:null,ftm:typeof n.ftmResponder==='boolean'?n.ftmResponder:null,mlo:null,warnings:[]};
 for(const id of [1,50])for(const r of get(id)||[]){const raw=r&127,v=raw/2;if(raw<120&&v>0)(r&128?a.basic:a.additional).push(v);}
 a.basic=unique(a.basic);a.additional=unique(a.additional).filter(v=>!a.basic.includes(v));
 const ht=get(45),vht=get(191),he=get(255,35),eht=get(255,108),heop=get(255,36);
 const pushWidth=w=>a.maxWidth=Math.max(a.maxWidth||0,w);
 const add=(tech,width,rx,tx,gi)=>{a.profiles.push({tech,width,rx:rx||[],tx:tx||[],gi});for(const p of [...rx||[],...tx||[]])a.maxNss=Math.max(a.maxNss||0,p.nss);};
 if(ht?.length>=26){
 a.technologies.push(T('fmt.paren',{text:'Wi-Fi 4',note:'802.11n / HT'}));const w=(u16(ht,0)&2)?40:20;pushWidth(w);
 let indices=[];for(let i=0;i<=76;i++)if(ht[3+(i>>3)]&(1<<(i&7)))indices.push(i);a.mcs.ht=range(indices);
 const rx=indices.filter(i=>i<=31).map(i=>({nss:Math.floor(i/8)+1,mcs:i%8}));
 // Equal Tx/Rx maps only when Tx defined and not marked unequal.
 const tx=(ht[15]&1)&&!(ht[15]&2)?rx:[];add('HT',w,rx,tx,(u16(ht,0)&(w===40?64:32)) ? .4 : .8);
 }
 if(vht?.length>=12){
 a.technologies.push(T('fmt.paren',{text:'Wi-Fi 5',note:'802.11ac / VHT'}));let w=(u16(vht,0)>>2)&3;if(w===3)a.warnings.push(T('adv.vhtWidthReserved'));else{w=w?160:80;pushWidth(w);const rx=mcsMap(vht,4,[7,8,9]),tx=mcsMap(vht,8,[7,8,9]);a.mcs.vht={rx,tx};add('VHT',w,rx,tx,(vht[0]&(w===80?32:64)) ? .4 : .8);}
 a.mu=!!(vht[2]&8);
 }
 if(he?.length>=21){
 a.technologies.push(T('fmt.paren',{text:'Wi-Fi 6',note:'802.11ax / HE'}));const flags=he[6],is24=C.band(n.frequency)==='2.4';
 const widths=[is24?(flags&2?40:20):(flags&4?80:20)];if(flags&8)widths.push(160);if(flags&16)widths.push(8080);
 let o=17,sets=[];for(const w of widths){const rx=mcsMap(he,o,[7,9,11]),tx=mcsMap(he,o+2,[7,9,11]);o+=4;if(!rx||!tx){a.warnings.push(T('adv.heMcsIncomplete'));break;}sets.push({width:w,rx,tx});pushWidth(w===8080?160:w);add('HE',w,rx,tx,.8);}
 a.mcs.he=sets; a.mu=(a.mu===true)||!!(he[10]&2)||!!(he[8]&0xc0);
 }
 if(eht?.length>=14&&he?.length>=21){
 a.technologies.push(T('fmt.paren',{text:'Wi-Fi 7',note:'802.11be / EHT'}));let widths=[];
 if(he[6]&2)widths=[40];else{if(he[6]&4)widths.push(80);if(he[6]&8)widths.push(160);if(eht[2]&2)widths.push(320);if(!widths.length)widths=[20];}
 let o=11,sets=[];for(const w of widths){if(o+3>eht.length){a.warnings.push(T('adv.ehtMcsIncomplete'));break;}
 let rx=[],tx=[];for(let j=0;j<3;j++){const r=eht[o+j]&15,t=eht[o+j]>>4,max=[9,11,13][j],min=[0,10,12][j];if(r>0&&r<=8)rx.push({nss:r,mcs:max,min});if(t>0&&t<=8)tx.push({nss:t,mcs:max,min});}o+=3;
 sets.push({width:w,rx,tx});pushWidth(w);add('EHT',w,rx,tx,.8);}
 a.mcs.eht=sets;a.mu=a.mu===true||!!(eht[9]&0x70)||!!(eht[2]&0x10);
 }
 if(!a.technologies.length&&n.standard)a.technologies.push(T('adv.standardSystem',{standard:C.standard(n.standard)}));
 if(a.basic.length||a.additional.length)a.technologies.push(T('adv.legacyRates',{max:Math.max(...a.basic,...a.additional)}));
 if(heop?.length>=6)a.bssColor={value:heop[3]&63,disabled:!!(heop[3]&128)};
 // TPC Report is an advertised power report, not a measurement of instantaneous Tx power.
 const tpc=get(35);if(tpc?.length===2){a.txPower=tpc[0]>127?tpc[0]-256:tpc[0];a.txPowerSource=T('adv.tpcReport');}
 const ext=get(127);if(ext?.length>=3)a.btm=!!(ext[2]&8);
 const rm=get(70);if(rm?.length>=5)a.rm=rm.some(v=>v!==0);
 const rsn=parseRsn(get(48)||[]);a.pmf=rsn.pmf??null;
 if((get(54)?.length||0)>=3)a.ft=true;else if(rsn.akms)a.ft=rsn.akms.some(v=>[3,4,9,13,16,17,19].includes(v));
 if(a.ftm===null&&ext?.length>=9)a.ftm=!!(ext[8]&64);
 a.mlo=parseMlo(get(255,107)||[]);
 if(n.mlo){
   const parsed=a.mlo||{},native=n.mlo,address=C.validMac(native.address)?native.address:null;
   const links=(native.links||[]).filter(l=>C.validMac(l.bssid));
   // Zero-filled vendor placeholders must not override a real beacon MLD or Link ID.
   if(address||links.length){
     const same=!address||!parsed.address||address.toLowerCase()===parsed.address.toLowerCase(),p=same?parsed:{};
     const merged=new Map((p.links||[]).map(l=>[l.id,l]));for(const l of links)merged.set(l.id,{...merged.get(l.id),...l});
     a.mlo={...p,...native,address:address||p.address,modes:p.modes??null,maxLinks:p.maxLinks??null,links:[...merged.values()]};
   }
 }
 if(a.mlo){const list=(a.mlo.links||[]).map(l=>({...l}));if(C.validMac(a.mlo.address)&&Number.isInteger(a.mlo.linkId)&&a.mlo.linkId>=0&&a.mlo.linkId<=15&&C.validMac(n.bssid)&&!list.some(l=>l.id===a.mlo.linkId))list.unshift({id:a.mlo.linkId,bssid:n.bssid,frequency:n.frequency,band:C.band(n.frequency),channel:C.channel(n.frequency),source:T('adv.currentAp')});const seen=new Set();a.mlo.links=list.filter(l=>{const key=l.id+':'+(l.bssid||'');if(seen.has(key))return false;seen.add(key);return true;});}
 a.rates={rx:peak(a.profiles,'rx'),tx:peak(a.profiles,'tx')};return a;
}
function peak(profiles,dir){let best=null;const bits=[1,2,2,4,4,6,6,6,8,8,10,10,12,12],code=[.5,.5,.75,.5,.75,2/3,.75,5/6,.75,5/6,.75,5/6,.75,5/6];
 for(const p of profiles){const w=p.width===8080?160:p.width;const isNew=['HE','EHT'].includes(p.tech),carriers=(isNew?{20:234,40:468,80:980,160:1960,320:3920}:{20:52,40:108,80:234,160:468})[w];if(!carriers)continue;
 for(const m of p[dir]){const rate=carriers*bits[m.mcs]*code[m.mcs]*m.nss/((isNew?12.8:3.2)+p.gi);if(!best||rate>best.mbps)best={mbps:rate,tech:p.tech,width:p.width,nss:m.nss,mcs:m.mcs,gi:p.gi};}}
 return best;
}
function usedChannels(n){const band=C.band(n.frequency),g=C.geometry(n);if(!band)return [];
 if((g.width||20)>20&&!g.center0)return [];
 if((g.width||20)===20)return [C.channel(n.frequency)].filter(v=>v!==null);
 let result=[];for(const [lo,hi] of C.spans(n))for(let f=lo+10;f<hi;f+=20){const ch=C.channel(f);if(ch!==null)result.push(ch);}return unique(result);
}
function support(v){return v===true?T('adv.supported'):v===false?T('adv.notDeclaredSupported'):T('common.notAvailable');}
function mcsText(v){if(typeof v==='string')return v;if(!v)return T('common.notAvailable');
 const summary=m=>m?.length?T('adv.mcsRange',{max:Math.max(...m.map(x=>x.mcs)),max2:Math.max(...m.map(x=>x.nss))}):T('adv.notDeclared');
 if(Array.isArray(v))return v.map(s=>T('adv.mcsWidthRxTx',{value:s.width===8080?'80+80':s.width,summary:summary(s.rx),summary2:summary(s.tx)})).join('\n');
 return T('adv.mcsRxTx',{summary:summary(v.rx),summary2:summary(v.tx)});
}
function rateCandidates(n,a,dir){
 const tech=({6:'HE',8:'EHT'})[n.standard],speed=n[dir+'Speed'],g=C.geometry(n);
 const result={candidates:[],reason:'',speed,tech};
 if(!tech){result.reason=T('adv.modelWifi67Only');return result;}
 if(!(speed>0)||!Number.isFinite(speed)){result.reason=T('adv.waitLinkSpeed');return result;}
 if(!g.width||g.width===8080||g.disabledBitmap){result.reason=T('adv.widthUnusable');return result;}
 const profiles=a.profiles.filter(p=>p.tech===tech&&p.width!==8080),apDir=dir==='rx'?'tx':'rx';
 if(!profiles.length){result.reason=T('adv.waitMcs',{tech});return result;}
 const bits=[1,2,2,4,4,6,6,6,8,8,10,10,12,12],codes=['1/2','1/2','3/4','1/2','3/4','2/3','3/4','5/6','3/4','5/6','3/4','5/6','3/4','5/6'];
 const seen=new Set();
 for(const w of [20,40,80,160,320].filter(w=>w<=g.width)){
   const p=profiles.filter(p=>p.width>=w).sort((p,q)=>p.width-q.width)[0];if(!p)continue;
   // Separate >=160 MHz MCS maps must not be substituted for a missing <=80 map.
   if(w<=80&&p.width>80)continue;
   for(const map of p[apDir])for(let nss=tech==='EHT'?1:map.nss;nss<=map.nss;nss++)for(let mcs=map.min||0;mcs<=map.mcs;mcs++)for(const gi of [.8,1.6,3.2]){
     const [num,den]=codes[mcs].split('/').map(Number),rate=({20:234,40:468,80:980,160:1960,320:3920})[w]*bits[mcs]*(num/den)*nss/(12.8+gi);
     // WifiInfo reports integer Mbps; accept integer rounding/truncation, not broad percentages.
     if(![Math.floor(rate+1e-8),Math.round(rate)].includes(speed))continue;
     const key=[w,nss,mcs,gi].join(':');if(seen.has(key))continue;seen.add(key);
     result.candidates.push({tech,width:w,nss,mcs,gi,coding:codes[mcs],qam:bits[mcs]===1?'BPSK':bits[mcs]===2?'QPSK':2**bits[mcs]+'-QAM',mbps:Number(rate.toFixed(1))});
   }
 }
 if(!result.candidates.length)result.reason=T('adv.noCandidate');
 return result;
}
return {analyze,parseMlo,parseRsn,parseTpe,usedChannels,mcsText,support,peak,bytes,range,rateCandidates};
});
