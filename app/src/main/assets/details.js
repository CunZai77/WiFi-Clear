(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./core.js'):root.WifiCore,typeof module==='object'&&module.exports?require('./advanced.js'):root.WifiAdvanced);if(typeof module==='object'&&module.exports)module.exports=api;else root.WifiDetails=api;})(typeof globalThis!=='undefined'?globalThis:this,function(C,A){
'use strict';const I18N=typeof WifiI18n!=='undefined'?WifiI18n:require('./i18n.js'),T=I18N.t;
const missing=()=>T('common.notAvailable'),privateValue=()=>T('details.noPerPacket');
const present=v=>v!==null&&v!==undefined&&v!=='';
const width=w=>w?(w===8080?'80+80':w)+' MHz':missing();
const rate=v=>Number.isFinite(v)&&v>0?v+' Mbps':missing();
const row=(label,code,value,note='')=>({label,code,value:present(value)?String(value):missing(),note});
const group=(name,description,rows)=>({name,description,rows});
function manufacturer(s){if(!s)return missing();const aliases=[[/Tp-Link/i,T('vendor.tplink')],[/Xiaomi/i,T('vendor.xiaomi')],[/Huawei/i,T('vendor.huawei')],[/Apple/i,T('vendor.apple')],[/Samsung/i,T('vendor.samsung')],[/ASUSTek/i,T('vendor.asus')],[/H3C/i,T('vendor.h3c')]];const alias=aliases.find(([re])=>re.test(s));return alias?alias[1]+'\n'+s:s;}
const technicalCodes=new Set(['SSID','BSSID','OUI','BSS Color','HT MCS','VHT MCS','HE MCS','EHT MCS','SU-MIMO','MU-MIMO','RSSI','OFDMA / OFDM','RU / MRU','MCS','NSS','GI','MLD','Link ID','PHY Rx','PHY Tx','BTM · 802.11v','FT · 802.11r','RM · 802.11k','PMF / MFP · 802.11w','FTM · 802.11mc','MLO · 802.11be','TPE / EIRP']);
function term(code){return ({'Modulation / QAM':'QAM','Tx power':'Tx','AP capability':'AP','Device Rx capability':'Rx','Device Tx capability':'Tx'})[code]||(technicalCodes.has(code)?code:'');}
function securityLabel(cap){
 if(!cap)return missing();
 if(/SAE/.test(cap)&&/PSK/.test(cap))return T('sec.wpa2wpa3Personal');
 if(/SAE/.test(cap))return T('sec.wpa3Personal');
 if(/OWE[-_]TRANSITION/.test(cap))return T('sec.oweTransition');
 if(/OWE/.test(cap))return T('sec.owe');
 if(/EAP/.test(cap))return T('sec.enterprise8021x');
 if(/PSK/.test(cap))return T('sec.personal',{security:C.security(cap)});
 return C.security(cap);
}
function capabilityText(cap){
 if(!cap)return missing();
 const items=[[/PSK/,T('sec.psk')],[/SAE/,T('sec.sae')],[/EAP/,T('sec.eap')],[/OWE/,T('sec.oweCipher')],[/CCMP/,T('sec.ccmp')],[/GCMP/,T('sec.gcmp')],[/TKIP/,T('sec.tkip')],[/ESS/,T('sec.ess')],[/IBSS/,T('sec.ibss')]];
 return items.filter(([re])=>re.test(cap)).map(([,label])=>label).join(T('fmt.semicolonSep'))||T('sec.otherFlags');
}
function power(a){return a.txPower===null?T('details.noTpc'):T('details.txPowerReported',{txPower:a.txPower});}
function powerLimit(a){return a.powerLimits.length?a.powerLimits.map(p=>(p.type===0?T('details.localEirp'):T('details.clientEirp'))+(p.category?T('details.subordinate'):'')+'\n'+p.limits.map(l=>T('fmt.labelValue',{label:width(l.width),value:l.unconstrained?T('details.noExtraLimit'):l.dbm+' dBm'})).join(T('fmt.semicolonSep'))).join('\n'):T('details.noEirp');}
const limitNote=()=>T('details.tpeNote');
const modelNote=()=>T('details.rateModelNote');
function modelRows(n,a,dir,current){
 const p=current?A.rateCandidates(n,a,dir):{candidates:[],reason:T('details.rateRefAfterConnect')};
 if(!p.candidates.length)return [row(T('details.rateRef'),'',p.reason,modelNote())];
 const values=(key,format=v=>v)=>[...new Set(p.candidates.map(x=>format(x[key])))].join(T('fmt.listSep'));
 const fields=[[T('details.refMcs'),'MCS','mcs',v=>p.tech+' MCS '+v],[T('details.refModulation'),'Modulation / QAM','qam'],[T('details.refCoding'),'Coding rate','coding'],[T('details.refNss'),'NSS','nss',v=>T('details.streamsN',{v})],[T('details.refWidth'),'Channel width','width',width],[T('details.refGi'),'GI','gi',v=>v+' μs']];
 return [Object.assign(row(T('details.rateRef'),'',T('details.matches',{length:p.candidates.length}),modelNote()),{estimate:true}),...fields.map(([label,code,key,f])=>Object.assign(row(label,code,values(key,f),''),{estimate:true})),Object.assign(row(T('details.allCandidates'),'',p.candidates.map(x=>T('details.candidateRow',{width:width(x.width),nss:x.nss,tech:x.tech,mcs:x.mcs,qam:x.qam,coding:x.coding,gi:x.gi,mbps:x.mbps})).join('\n\n'),T('details.candidatesNote')),{estimate:true})];
}
function estimate(p){return p?T('details.mbpsEstimated',{value:p.mbps.toFixed(1)}):missing();}
function estimateNote(p){return p?T('details.candidateNote',{tech:p.tech,width:width(p.width),nss:p.nss,mcs:p.mcs,gi:p.gi}):T('details.needMcs');}
function model(n={},current=false){
 const a=A.analyze(n),m=a.mlo,g=C.geometry(n);const radioWidth=g.width?width(g.width):missing();
 const warn=n.ies?.length?T('details.parsedFromBeacon'):n.iesStatus==='api'?T('details.noIeApi'):T('details.waitIe');
 const nativeMlo=!!m?.address;
 const info=[
 group(T('details.identity'),T('details.identityDesc'),[
 row(T('common.networkName'),'SSID',n.ssid||T('details.hiddenOrNoPermission')),row(T('common.bssid'),'BSSID',n.bssid),row(T('common.ouiPrefix'),'OUI',n.oui||(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(n.bssid||'')?n.bssid.slice(0,8).replaceAll(':','-').toUpperCase():null)),row(T('details.vendor'),'Manufacturer',manufacturer(n.manufacturer),T('details.vendorNote'))]),
 group(T('details.security'),T('details.securityDesc'),[
 row(T('details.authType'),'Security type',securityLabel(n.capabilities)),row(T('details.securityReading'),'',capabilityText(n.capabilities)),row(T('details.rawFlags'),'Capabilities',n.capabilities,T('details.rawFlagsNote'))]),
 group(T('details.spectrum'),T('details.spectrumDesc'),[
 row(T('details.beaconFreq'),'Beacon',n.frequency?T('details.freqChannel',{value:(n.frequency/1000).toFixed(3),channel:C.channel(n.frequency)??T('common.unknown')}):missing()),
 row(T('details.channelSpan'),'All channels used',A.usedChannels(n).join(T('fmt.listSep'))||missing(),T('details.channelSpanNote',{source:g.source})),
 row(T('details.disabledSub'),'',g.disabledBitmap===null||g.disabledBitmap===undefined?T('details.noPunctureMap'):g.disabledBitmap?A.usedChannels(n).filter((_,i)=>g.disabledBitmap&(1<<i)).join(T('fmt.listSep'))||T('details.bitmapCheck'):T('details.noDisabled'),T('details.disabledNote')),
 row(T('details.currentWidth'),'Channel width · current',radioWidth,T('details.currentWidthNote')),
 row(T('details.maxWidth'),'Channel width · max',width(a.maxWidth),T('details.maxWidthNote')),
 row(T('details.bssColor'),'BSS Color',a.bssColor?''+a.bssColor.value+(a.bssColor.disabled?T('details.disabled'):'') :missing(),T('details.bssColorNote')),
 row(T('details.tpcPower'),'Transmit power',power(a),T('details.tpcPowerNote')),
 row(T('details.eirpLimit'),'TPE / EIRP',powerLimit(a),limitNote())]),
 group(T('details.radioCaps'),T('details.radioCapsDesc'),[
 row(T('details.standards'),'Supported technologies',a.technologies.slice().reverse().join('\n')||missing()),
 row(T('details.basicRates'),'Basic rates',a.basic.length?a.basic.join(T('fmt.listSep'))+' Mbps':missing(),T('details.basicRatesNote')),
 row(T('details.otherRates'),'Additional rates',a.additional.length?a.additional.join(T('fmt.listSep'))+' Mbps':missing()),
 row(T('details.mcsWifi4'),'HT MCS',A.mcsText(a.mcs.ht)),row(T('details.mcsWifi5'),'VHT MCS',A.mcsText(a.mcs.vht)),row(T('details.mcsWifi6'),'HE MCS',A.mcsText(a.mcs.he)),row(T('details.mcsWifi7'),'EHT MCS',A.mcsText(a.mcs.eht)),
 row(T('details.suMimo'),'SU-MIMO',a.maxNss?T('details.maxNss',{maxNss:a.maxNss}):missing(),T('details.suMimoNote')),
 row(T('details.muMimo'),'MU-MIMO',A.support(a.mu),T('details.muMimoNote'))]),
 group(T('details.roamingCaps'),T('details.roamingCapsDesc'),[
 row(T('details.btm'),'BTM · 802.11v',A.support(a.btm),T('details.btmNote')),
 row(T('details.ft'),'FT · 802.11r',A.support(a.ft)),row(T('details.rm'),'RM · 802.11k',A.support(a.rm)),row(T('details.pmf'),'PMF / MFP · 802.11w',a.pmf),row(T('details.ftm'),'FTM · 802.11mc',A.support(a.ftm)),row(T('details.mlo'),'MLO · 802.11be',nativeMlo?T('details.mloDetected',{address:m.address}):missing(),T('details.mloNote'))])];
 const currentNote=current?T('details.operDesc'):T('details.notConnectedOper');
 const oper=[group(T('details.signalState'),currentNote,[row(T('details.rssi'),'RSSI',C.validRssi(n.rssi)?n.rssi+' dBm':missing(),current?T('details.fromConnection'):T('details.fromScan')),row(T('details.tpcPower'),'Tx power',power(a),T('details.tpcNotPhone')),row(T('details.eirpLimit'),'TPE / EIRP',powerLimit(a),limitNote())])];
 for(const dir of ['rx','tx']){
 const rx=dir==='rx',ap=a.rates[rx?'tx':'rx'];
 const unreported=(label,code,note='')=>Object.assign(row(label,code,current?privateValue():T('details.notConnectedAp'),note),{deferred:true});
 oper.push(group(rx?T('details.rxDirection'):T('details.txDirection'),T('details.rateSourceNote'),[
 row(T('details.phyRate'),rx?'PHY Rx':'PHY Tx',current?rate(n[dir+'Speed']):T('details.notConnectedAp')),
 row(T('details.apWidth'),'Channel width',radioWidth,T('details.apWidthNote',{source:g.source})),
 row(T('details.apMaxRate'),'AP capability',estimate(ap),estimateNote(ap)),row(T('details.phoneMaxRate'),rx?'Device Rx capability':'Device Tx capability',current?rate(n[rx?'maxRxSpeed':'maxTxSpeed']):T('details.notConnectedAp'),current?T('details.phoneMaxRateNote',{deviceModel:n.deviceModel||T('common.thisPhone')}):T('details.onlyCurrent')),
 ...modelRows(n,a,dir,current),
 unreported(T('details.accessMode'),'OFDMA / OFDM',T('details.noPpdu')),
 unreported(T('details.currentRu'),'RU / MRU',T('details.ruNote')),
 unreported(T('details.currentMcs'),'MCS'),unreported(T('details.currentModulation'),'Modulation / QAM'),unreported(T('details.currentCoding'),'Coding rate'),unreported(T('details.currentNss'),'NSS'),unreported(T('details.currentDataWidth'),'Channel width',T('details.radioWidthNote',{radioWidth})),unreported(T('details.currentGi'),'GI')
 ]));}
 const mlo=[group(T('details.mld'),T('details.mldDesc'),[
 row(T('details.mldAddress'),'MLD',m?.address?T('details.mldAp',{address:m.address}):T('details.noMldAddress'),T('details.mldFiltered')),
 row(T('details.emlModes'),'Supported modes',m?.modes===null||m?.modes===undefined?T('details.waitMlCaps'):m.modes.length?m.modes.join('\n'):T('details.noEml'),T('details.emlNote')),
 row(T('details.maxSimLinks'),'Maximum simultaneous links',m?.maxLinks,T('details.maxSimLinksNote')),
 row(T('details.affiliatedCount'),'Affiliated signals',m?.links?.length?m.links.length:missing(),T('details.affiliatedNote')),
 row(T('details.associatedLinks'),'Associated links',current&&present(m?.associatedCount)?m.associatedCount:missing(),T('details.android14')),
 row(T('details.linkId'),'Link ID',m?.linkId>=0?m.linkId:missing())
 ])];
 return {info,oper,mlo,links:m?.links||[],analysis:a,note:warn};
}
function report(n,current){const m=model(n,current);return T('details.reportBody',{map:[T('details.sectionInfo'),T('details.sectionOper'),T('details.sectionMlo')].map((name,i)=>name+'\n'+m[['info','oper','mlo'][i]].map(g=>g.name+'\n'+g.rows.map(r=>T('fmt.labelValue',{label:term(r.code)?T('fmt.paren',{text:r.label,note:term(r.code)}):r.label,value:r.note?T('fmt.paren',{text:r.value,note:r.note}):r.value})).join('\n')).join('\n')).join('\n\n'),map2:m.links.map(l=>T('details.linkReportRow',{id:l.id,bssid:l.bssid||T('details.addressMissing'),state:l.state||T('details.stateMissing')})).join('\n')});}
return {model,report,term,securityLabel,capabilityText};
});
