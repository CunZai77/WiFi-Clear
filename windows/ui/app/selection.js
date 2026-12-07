(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiSelection=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
// SSID is a display name, never an identity key: Mesh nodes may share a name.
function key(value){const s=String(value||'').toLowerCase();return /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(s)&&!['02:00:00:00:00:00','00:00:00:00:00:00','ff:ff:ff:ff:ff:ff'].includes(s)&&!(parseInt(s.slice(0,2),16)&1)?s:'';}
function mergeIes(primary=[],secondary=[]){
 const group=e=>e.id+':'+(e.ext||0),seen=new Set(primary.map(group));
 return [...primary,...secondary.filter(e=>!seen.has(group(e)))].map(e=>({...e}));
}
function cleanMlo(m){if(!m)return null;const out=copy(m);if(!key(out.address))delete out.address;out.links=(out.links||[]).filter(l=>key(l.bssid));if(!out.address&&!out.links.length)return null;return out;}
const copy=n=>JSON.parse(JSON.stringify(n||{}));
function choices(data={},seed){
 const byId=new Map();
 for(const n of data.networks||[]){const id=key(n.bssid);if(!id)continue;const prev=byId.get(id);if(!prev||(n.ageMs??Infinity)<(prev.ageMs??Infinity))byId.set(id,n);}
 const c=data.connection||{};if(c.connected&&key(c.bssid)&&!byId.has(key(c.bssid)))byId.set(key(c.bssid),c);
 if(seed&&key(seed.bssid)&&!byId.has(key(seed.bssid)))byId.set(key(seed.bssid),seed);
 return [...byId.values()].map(copy);
}
function scannedOnly(n){
 const out=copy(n);
 for(const f of ['connected','linkSpeed','rxSpeed','txSpeed','maxRxSpeed','maxTxSpeed','deviceModel','ip','gateway','dns','validated'])delete out[f];
 if(out.mlo){delete out.mlo.associatedCount;out.mlo.links=(out.mlo.links||[]).map(l=>{const x={...l};for(const f of ['state','rxSpeed','txSpeed'])delete x[f];return x;});}
 return out;
}
function resolve(data={},bssid,seed={}){
 const id=key(bssid),c=data.connection||{};
 const scan=(data.networks||[]).filter(n=>id&&key(n.bssid)===id).sort((a,b)=>(a.ageMs??Infinity)-(b.ageMs??Infinity))[0];
 const live=!!(id&&c.connected&&key(c.bssid)===id);
 const base=scan||(key(seed.bssid)===id?seed:{}),n=scannedOnly(base);
 if(live){
   const connection=copy(c),scanMlo=cleanMlo(n.mlo),scanIes=n.ies||[];
   Object.assign(n,connection);
   n.ies=(scan?.ageMs??Infinity)<120000?mergeIes(scanIes,connection.ies||[]):mergeIes(connection.ies||[],scanIes);
   const cm=cleanMlo(connection.mlo);
   if(cm){
     const compatible=!scanMlo?.address||!cm.address||scanMlo.address===cm.address;
     const links=new Map((compatible?scanMlo?.links||[]:[]).map(l=>[l.id,l]));
     for(const l of cm.links||[])links.set(l.id,{...links.get(l.id),...l});
     n.mlo={...(compatible?scanMlo:{}),...cm,links:[...links.values()]};
   }else if(scanMlo)n.mlo=scanMlo;else delete n.mlo;
 }
 if(id)n.bssid=id;
 return {n,live,recordMissing:!scan&&!live};
}
return {key,choices,resolve,scannedOnly,mergeIes};
});
