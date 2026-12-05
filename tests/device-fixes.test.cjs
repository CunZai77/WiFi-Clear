// Fixes from the first test build on a phone: scan cooldown, vendor wording, centred dialogs, in-app pickers.
const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),ASSETS=path.join(ROOT,'app/src/main/assets'),JAVA=path.join(ROOT,'app/src/main/java/cn/wificlear/app');
const read=f=>fs.readFileSync(path.join(ASSETS,f),'utf8'),java=f=>fs.readFileSync(path.join(JAVA,f),'utf8');
const I18N=require('../app/src/main/assets/i18n.js');
const V=require('../app/src/main/assets/vendors.js'),D=require('../app/src/main/assets/details.js');
let n=0;function t(name,f){f();n++;console.log('PASS '+name);}
const catalogs=Object.fromEntries(['zh-CN','zh-TW','en','ja','ko','tr','ru','de'].map(l=>[l,require('../app/src/main/assets/i18n/'+l+'.js')]));

// ---- 1. Scan cooldown ----
t('the app has no scan cooldown of its own: every press asks Android',()=>{
 const s=java('MainActivity.java'),scan=s.slice(s.indexOf('private void scan(){'),s.indexOf('private void requestScanPermissions'));
 A(!/lastScanRequest|32000|scan_cooldown/.test(s),'no cooldown state left');
 A(/wifi\.startScan\(\)/.test(scan));
 A(!/scanState="throttled"/.test(s),'no throttled state that would bring the banner back');
});
t('a refused or empty scan is a short note, never a countdown or a banner',()=>{
 const s=java('MainActivity.java');
 A(/if\(refused\)error\(L10n\.s\(R\.string\.scan_no_new\)\)/.test(s));
 A(/ours&&!intent\.getBooleanExtra\(WifiManager\.EXTRA_RESULTS_UPDATED,false\)/.test(s),'only the app\'s own scan gets a note');
 const app=read('app.js');A(/else if\(data\.scanState==='failed'\)html=/.test(app));A(!/'throttled'/.test(app));
 for(const f of fs.readdirSync(path.join(ROOT,'app/src/main/res')).filter(d=>d.startsWith('values'))){
  const p=path.join(ROOT,'app/src/main/res',f,'strings.xml');if(!fs.existsSync(p))continue;const x=fs.readFileSync(p,'utf8');
  A(!/scan_cooldown|scan_not_accepted|scan_timeout/.test(x),f);A(!/%1\$d/.test((x.match(/name="scan_no_new">([^<]*)/)||[])[1]||''),f+' has no countdown');
 }
});
t('a refused request while a scan is in flight keeps that scan in progress',()=>{
 const s=java('MainActivity.java'),scan=s.slice(s.indexOf('private void scan(){'),s.indexOf('private void requestScanPermissions'));
 A(!/scanning=wifi\.startScan\(\)/.test(scan),'the result of startScan() must not overwrite an in-flight scan');
 A(/if\(wifi\.startScan\(\)\)\{scanning=true;scanState="scanning";/.test(scan),'an accepted request starts (or restarts) the scan');
 A(/else if\(!scanning\)\{refused=true;scanState="ready";/.test(scan),'only a refusal with no scan in flight returns to ready and shows the note');
 A(!/lastScanRequest|scanCooldown|SystemClock\.elapsedRealtime\(\)-/.test(scan),'no cooldown or throttle of the app\'s own');
});
t('settings explain how to turn the system limit off, in every language, with Android\'s own wording',()=>{
 const words={'zh-CN':['开发者选项','WLAN 扫描调节'],'zh-TW':['開發人員選項','Wi-Fi 掃描調節'],en:['Developer options','Wi-Fi scan throttling'],ja:['開発者向けオプション','Wi-Fi スキャン スロットリング'],ko:['개발자 옵션','Wi-Fi 검색 제한'],tr:['Geliştirici seçenekleri','Kablosuz ağ taramasını sınırlandır'],ru:['Для разработчиков','Ограничивать поиск сетей Wi-Fi'],de:['Entwickleroptionen','Drosselung der WLAN-Suche']};
 for(const [l,ws] of Object.entries(words))for(const w of ws)A(catalogs[l]['settings.scanThrottle'].includes(w),l+': '+w);
 A(read('app.js').includes("T('settings.scanThrottle')"));
});

// ---- 2. Vendor lookup ----
const nets=[{bssid:'64:64:4a:9c:1e:05',manufacturer:'Xiaomi Communications Co Ltd',registry:'MA-L',registryPrefix:'64644A',ssid:'Xiaomi_9C1E'},
 {bssid:'66:64:4a:9c:1e:07',ssid:'Mesh'},{bssid:'7e:64:4a:9c:1e:06',ssid:''},{bssid:'0a:11:22:33:44:55',ssid:'Phone'},
 {bssid:'5c:a0:02:b0:db:38',ssid:'CPE-DB38',addressKind:'global'},{bssid:'70:b3:d5:d9:f0:01',manufacturer:'"Digital Solutions" JSC',registry:'MA-S',registryPrefix:'70B3D5D9F'}];
t('registry names get their local name; MA-M and MA-S blocks show their size and prefix',()=>{
 I18N.setChoice('zh-CN');
 A.equal(V.describe(nets[0],nets).vendor,'小米\nXiaomi Communications Co Ltd');
 A.equal(V.describe(nets[5],nets).vendor,'"Digital Solutions" JSC\nIEEE MA-S 70-B3-D5-D9-F');
 for(const [name,zh] of [['zte corporation','中兴'],['Fiberhome Telecommunication Technologies Co.,LTD','烽火'],['Huawei Device Co., Ltd.','华为'],['New H3C Technologies Co., Ltd','新华三'],['Ruijie Networks Co.,LTD','锐捷'],['Tenda Technology Co.,Ltd.Dongguan branch','腾达'],['Shenzhen Mercury Communication Technologies Co.,Ltd.','水星（Mercury）'],['Shenzhen Skyworth Digital Technology CO., Ltd','创维'],['Tozed Kangwei Tech Co., Ltd','通则康威'],['Quectel Wireless Solutions Co.,Ltd.','移远'],['Fibocom Wireless Inc.','广和通'],['Spreadtrum Communications (Shanghai) Co., Ltd.','紫光展锐'],['MediaTek Inc','联发科'],['Qualcomm Inc.','高通'],['Realtek Semiconductor Corp.','瑞昱'],['China Mobile IOT Company Limited','中移物联'],['China Mobile Group Device Co.,Ltd.','中国移动'],['Unicom Vsens Telecommunications Co., Ltd.','中国联通'],['Tp-Link Technologies Co.,Ltd.','普联（TP-Link）'],['Honor Device Co., Ltd.','荣耀'],['Mercury Corporation',null]])
  A.equal(V.aliasKey(name)?I18N.t('vendor.'+V.aliasKey(name)):null,zh,name);
 A.equal(V.describe({bssid:'00:00:00:00:00:01',manufacturer:'Private'},[]).vendor,I18N.t('details.vendorPrivate'));
});
t('locally administered addresses say so, and point to the registered radio they most likely belong to',()=>{
 I18N.setChoice('zh-CN');
 A(V.isLocal('7e:64:4a:9c:1e:06')&&V.isLocal('02:00:00:00:00:00')&&!V.isLocal('5c:a0:02:b0:db:38')&&!V.isLocal('03:00:00:00:00:00'));
 const onlyBit=V.describe(nets[1],nets);A.equal(onlyBit.kind,'local');
 A.equal(onlyBit.vendor,I18N.t('details.vendorLocal')+'\n'+I18N.t('details.vendorSameDevice',{vendor:'小米',bssid:'64:64:4a:9c:1e:05'}));
 A.equal(V.sibling(nets[2],nets).bssid,'64:64:4a:9c:1e:05','octets two to five agree (BSS index in the first octet)');
 A.equal(V.sibling(nets[3],nets),null);A.equal(V.describe(nets[3],nets).vendor,I18N.t('details.vendorLocal'));
 A(!V.describe(nets[1],nets).vendor.includes(I18N.t('common.notInOui')));
});
t('a globally unique prefix missing from the table is not called local, and the name line is a separate guess',()=>{
 I18N.setChoice('zh-CN');
 const d=V.describe(nets[4],nets);A.equal(d.kind,'global');A.equal(d.vendor,I18N.t('details.vendorUnlisted'));A.equal(d.guessKey,'genericCpe');
 const rows=D.model(nets[4],false,nets).info[0].rows,labels=rows.map(r=>r.label);
 A(labels.includes(I18N.t('details.vendor'))&&labels.includes(I18N.t('details.nameGuess')),'two separate rows');
 A.equal(rows.find(r=>r.label===I18N.t('details.vendor')).value,I18N.t('details.vendorUnlisted'),'the guess never enters the registry row');
 A.equal(D.model({bssid:'64:64:4a:9c:1e:05',ssid:'Home'},false,[]).info[0].rows.filter(r=>r.label===I18N.t('details.nameGuess')).length,0,'no guess row without a match');
});
t('default network names map to a brand, operator or device type',()=>{
 const cases={'ZTE_5G_A1B2':'zte','ZTE-F50-1234':'zte','CMCC-5G-x':'cmcc','ChinaNet-AbCd':'ctcc','CU_7fA2':'cucc','VN007-5G-3C1D':'cuvn','FiberHome-A1':'fiberhome','CPE-DB38':'genericCpe','5G_CPE_1A2B':'genericCpe','HUAWEI-5G-CPE-1':'huawei','TP-LINK_8F2A':'tplink','MERCURY_3C':'mercury','Tenda_0A1B2C':'tenda','Xiaomi_9C1E':'xiaomi','Redmi_AX6':'xiaomi','HONOR-1':'honor','4G-UFI-12':'genericMifi','Home_5G':null,'My CPE':null,'':null,'CPEX':null};
 for(const [ssid,key] of Object.entries(cases))A.equal(V.guessKey(ssid),key,ssid);
});
t('every brand key the tables use exists in every catalog',()=>{
 const keys=new Set([...V.ALIASES,...V.SSID_PATTERNS].map(([,k])=>'vendor.'+k));
 for(const [l,c] of Object.entries(catalogs))for(const k of keys)A(c[k],l+' '+k);
});
t('the note says the registry line is authoritative, names the radio maker not the model, and the name line is a guess',()=>{
 const zh=catalogs['zh-CN']['details.vendorNote'],en=catalogs.en['details.vendorNote'];
 A(zh.includes('注册库')&&zh.includes('不是设备型号')&&zh.includes('按名称推测'));A(en.includes('registry')&&en.includes('not the device model')&&en.includes('Guess from name'));
 for(const c of Object.values(catalogs))A(!/不依据|never guessed|nie aus dem/.test(c['details.vendorNote']));
});
t('the offline table records its source, date and counts and keeps 24, 28 and 36-bit prefixes',()=>{
 const head=read('oui.tsv').split('\n',6).join('\n');
 A(/downloaded \d{4}-\d{2}-\d{2}/.test(head)&&/manuf\.gz/.test(head)&&/MA-M \d+/.test(head)&&/MA-S\/IAB \d+/.test(head));
 const notice=read('THIRD_PARTY_NOTICE.txt'),counts=head.match(/Prefixes: (\d+)/)[1];
 A(notice.includes(counts),'the notice states the same count');A(!fs.existsSync(path.join(ASSETS,'oui.json')));
 A(java('RadioDetails.java').includes('oui.tsv'));
});

// ---- 3. Dialog placement ----
t('dialogs are centred between the system bars: margin:auto comes back after the global reset, with a maximum height and inner scrolling',()=>{
 const css=read('style.css'),reset=css.indexOf('*{box-sizing:border-box;margin:0;padding:0}'),rule=css.lastIndexOf('\ndialog{');
 A(reset>=0&&rule>reset);const body=css.slice(rule,css.indexOf('}',rule));
 for(const p of ['margin:auto','top:var(--safe-top);right:var(--safe-right);bottom:var(--safe-bottom);left:var(--safe-left)','max-height:calc(100% - 32px - var(--safe-top) - var(--safe-bottom))','overflow-y:auto','width:calc(100% - 32px - var(--safe-left) - var(--safe-right))'])A(body.includes(p),p);
 A(/\.detail-tabs\.stuck\{box-shadow:[^}]*var\(--surface\)/.test(css),'the stuck tab bar covers what scrolls above it');
});

// ---- 4. Controls the system would draw ----
t('no native confirm, alert or prompt is left in the interface',()=>{
 for(const f of fs.readdirSync(ASSETS).filter(f=>f.endsWith('.js')&&f!=='ui-controls.js')){const s=read(f).replace(/^\s*\/\/.*$/gm,'');A(!/\b(?:root|window)\.(?:confirm|alert|prompt)\(|[^.\w](?:alert|prompt)\(/.test(s),f);}
});
t('every select gets the in-app picker; the module loads on every page and the WebView serves it',()=>{
 const ui=read('ui-controls.js');A(/MutationObserver/.test(ui)&&/querySelectorAll\('select'\)/.test(ui)&&/dispatchEvent\(new Event\('change'/.test(ui));
 A(/role','listbox'/.test(ui)&&/aria-selected/.test(ui)&&/ArrowDown/.test(ui),'keyboard and screen reader support');
 A(read('index.html').includes('<script src="ui-controls.js'));A(java('MainActivity.java').includes('"/ui-controls.js"')&&java('MainActivity.java').includes('"/vendors.js"'));
 A(/\.native-select\{display:none!important\}/.test(read('style.css')));
});
t('native screens use the app theme, not the stock Material teal',()=>{
 const m=fs.readFileSync(path.join(ROOT,'app/src/main/AndroidManifest.xml'),'utf8');A(m.includes('android:theme="@style/WifiTheme"')&&!m.includes('@android:style/Theme.Material'));
 for(const f of ['values','values-night']){const s=fs.readFileSync(path.join(ROOT,'app/src/main/res',f,'styles.xml'),'utf8');A(/colorAccent">@color\/wc_accent/.test(s)&&/alertDialogTheme/.test(s),f);}
 const sv=java('SurveyActivity.java');A(!/0xff168c76|0xff102d28|0xff173f36|Toast\.makeText/.test(sv));
});
console.log('DEVICE_FIXES_TESTS_OK '+n);
