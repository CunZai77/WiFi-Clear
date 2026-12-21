// Browser coverage of the generated Windows page and separate synthetic preview.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const check=require('./checks.cjs');
const app=path.resolve(__dirname,'../app');
const baseline=process.env.WIFI_UI_BASELINE;
const output=path.resolve(process.argv[2]||'build/windows-preview-browser');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.woff2':'font/woff2','.tsv':'text/plain; charset=utf-8'};
const service=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const [prefix,...pieces]=url.pathname.slice(1).split('/');
 const base=prefix==='app'?app:prefix==='baseline'?baseline:null;
 if(!base||pieces.some(part=>!part||part==='..')){res.writeHead(404).end();return;}
 const file=path.join(base,...pieces);
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
 res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
 fs.createReadStream(file).pipe(res);
});
const bssid='02:50:00:00:00:01';
const liveData={platform:'windows',adapter:{present:true,name:'Fixture WLAN',state:'connected'},
 permission:true,locationEnabled:true,wifiEnabled:true,scanState:'idle',message:'',sampleTime:Date.parse('2026-12-01T09:41:00Z'),
 connection:{connected:true,ssid:'Test WLAN',bssid,rssi:-56,frequency:5180,ip:'192.0.2.15',gateway:'192.0.2.1',rxSpeed:400},
 networks:[{ssid:'Test WLAN',bssid,rssi:-56,frequency:5180,ageMs:1000,privacy:true,securityKnown:false,capabilities:'[WINDOWS-PROTECTED-UNKNOWN]'}]};
const errors=[];
async function smoke(browser,base){
 const page=await browser.newPage({viewport:{width:1280,height:800},locale:'en-US'});
 page.on('pageerror',error=>errors.push(error.message));
 const loaded=[];
 page.on('request',request=>loaded.push(request.url()));
 await page.addInitScript(()=>{
  const records=[],listeners=[];
  window.testHost={records,emit:(event,data)=>listeners.forEach(fn=>fn({data:{event,data}}))};
  window.__wificlearHost={dark:false,languages:'en-US',version:'1.2.0',os:'fixture'};
  const chrome=window.chrome||{};
  Object.defineProperty(chrome,'webview',{value:{
   postMessage:message=>records.push(message),
   addEventListener:(name,fn)=>{if(name==='message')listeners.push(fn);}
  }});
  if(!window.chrome)window.chrome=chrome;
 });
 await page.goto(base+'/app/index.html',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForFunction(()=>testHost.records.some(message=>message.m==='refresh'));
 await page.evaluate(data=>testHost.emit('onNativeData',data),liveData);
 await page.evaluate(()=>testHost.emit('onScanProgress','queued'));
 await page.getByRole('status').filter({hasText:'Wi-Fi scan queued'}).waitFor();
 await page.keyboard.press('F5');
 assert.equal(await page.evaluate(()=>testHost.records.at(-1).m),'scan');
 await page.evaluate(data=>testHost.emit('onNativeData',data),liveData);
 await page.locator('.sidebar [data-page="networks"]').click();
 await page.getByText('Test WLAN',{exact:true}).first().waitFor();
 assert.equal(await page.evaluate(()=>WifiCore.security('[WINDOWS-PROTECTED-UNKNOWN]')),'Unknown');
 assert(!loaded.some(url=>url.includes('mock-bridge')||url.includes('preview.html')));
 await page.screenshot({path:path.join(output,'live-networks-fixture.png')});
 await page.locator('.sidebar [data-page="professional"]').click();
 const openTool=id=>page.locator('[data-pro-tool="'+id+'"]').first().click();
 const back=()=>page.keyboard.press('Alt+ArrowLeft');
 const lastMessage=()=>page.evaluate(()=>testHost.records.at(-1));
 const suiteRun=()=>page.locator('[data-suite-action="run"]').click();
 const suiteDone=async(kind,rows=[])=>page.evaluate(({kind,rows})=>{
  testHost.emit('onSuiteEvent',{type:'start',id:'fixture-'+kind,kind,target:kind==='ipquery'?'':'example.test'});
  for(const row of rows)testHost.emit('onSuiteEvent',{type:'row',id:'fixture-'+kind,kind,...row});
  testHost.emit('onSuiteEvent',{type:'done',id:'fixture-'+kind,kind,reason:'Completed',completed:true});
 },{kind,rows});
 assert.equal(await page.locator('[data-pro-tool="walk"]').count(),0);
 await openTool('ssh');
 await page.locator('[data-win-terminal] [name="target"]').fill('router.test');
 await page.locator('[data-win-terminal] [name="user"]').fill('operator');
 await page.locator('[data-win-terminal] [type="submit"]').click();
 assert.deepEqual(await lastMessage(),{m:'openTerminal',a:['router.test',22,'ssh','operator']});
 assert.equal(await page.locator('[type="password"]').count(),0);
 await back();
 await openTool('telnet');
 await page.locator('[data-win-terminal] [name="target"]').fill('192.0.2.2');
 await page.locator('[data-win-terminal] [type="submit"]').click();
 assert.deepEqual(await lastMessage(),{m:'openTerminal',a:['192.0.2.2',23,'telnet','']});
 await back();
 await openTool('discovery');
 await page.locator('[data-extra-action="discover"]').click();
 assert.deepEqual(JSON.parse((await lastMessage()).a[0]),{kind:'discovery'});
 await page.evaluate(()=>{
  const kind='discovery',id='neighbors';
  testHost.emit('onProEvent',{kind,id,type:'start'});
  testHost.emit('onProEvent',{kind,id,type:'row',neighbors:[{observed:true,ip:'192.0.2.2',mac:'00:00:00:00:00:01',interfaceIndex:3,vendor:'Test'}]});
  testHost.emit('onProEvent',{kind,id,type:'done',reason:'Completed'});
 });
 await page.getByText('Windows interface 3 · Test',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-device-action]').count(),0);
 const browse=page.getByRole('button',{name:'Browse authorized LAN services'});
 await browse.focus();
 await page.keyboard.press('Enter');
 assert.deepEqual(JSON.parse((await lastMessage()).a[0]),{kind:'discovery',services:true});
 await page.evaluate(()=>{
  const kind='discovery',id='services';
  testHost.emit('onProEvent',{kind,id,type:'start'});
  testHost.emit('onProEvent',{kind,id,type:'row',neighbors:[{observed:true,ip:'192.0.2.2',interfaceIndex:3,vendor:'Test'}]});
  testHost.emit('onProEvent',{kind,id,type:'row',services:[{label:'Example Printer (_ipp._tcp.local)',protocol:'mDNS',address:''},
   {label:'UPnP root device',protocol:'SSDP',address:'192.0.2.3'}],interfaceIndex:3,mdnsCode:0,ssdpCode:0});
  testHost.emit('onProEvent',{kind,id,type:'done',reason:'Completed'});
 });
 await page.getByText('Example Printer (_ipp._tcp.local)',{exact:true}).waitFor();
 await page.getByText('UPnP root device · 192.0.2.3',{exact:true}).waitFor();
 await page.screenshot({path:path.join(output,'live-neighbor-cache.png')});
 await back();
 await openTool('ports');
 await page.locator('[data-suite-input="target"]').fill('192.0.2.2');
 await page.locator('[data-suite-input="ports"]').fill('22-443');
 const previous=await lastMessage();
 await suiteRun();
 assert.deepEqual(await lastMessage(),previous);
 await page.locator('[data-suite-input="ports"]').fill('22, 443');
 await suiteRun();
 assert.deepEqual(JSON.parse((await lastMessage()).a[0]),{kind:'ports',target:'192.0.2.2',ports:'22, 443',timeout:800});
 await suiteDone('ports');
 await back();
 const beforeIp=await lastMessage();
 await openTool('publicip');
 assert.deepEqual(await lastMessage(),beforeIp);
 await suiteRun();
 assert.deepEqual(JSON.parse((await lastMessage()).a[0]),{kind:'ipquery',target:'',lang:'en'});
 await suiteDone('ipquery',[{stage:'ipquery',status:'ok',ip:'2001:db8::1',source:'ipify',provider:'ipwho.is',
  country:'Example',city:'Metro',isp:'Lab ISP'}]);
 await page.getByText('Example · Metro',{exact:true}).last().waitFor();
 await page.getByText('Lab ISP',{exact:true}).last().waitFor();
 await suiteRun();
 await suiteDone('ipquery',[{stage:'ipquery',status:'ok',ip:'203.0.113.2'}]);
 await page.getByText('203.0.113.2',{exact:true}).last().waitFor();
 await page.getByText('Location unavailable',{exact:true}).last().waitFor();
 assert.equal(await page.getByText('Lab ISP',{exact:true}).count(),0);
 await back();
 await openTool('health');
 await page.locator('.health-section').last().locator('summary').click();
 await page.locator('[data-suite-input="dns"]').fill('example.test');
 await page.locator('[data-suite-input="url"]').fill('https://example.test/');
 await suiteRun();
 assert.deepEqual(JSON.parse((await lastMessage()).a[0]),{kind:'health',target:'192.0.2.1',dns:'example.test',url:'https://example.test/'});
 await suiteDone('health',[{stage:'dns',status:'ok',detail:'192.0.2.3'},{stage:'web',status:'ok',code:200,ms:20}]);
 assert(!await page.getByText('LAN throughput',{exact:true}).count());
 await page.screenshot({path:path.join(output,'live-health.png')});
 await back();
 await openTool('speedtest');
 assert.equal(await page.locator('[data-suite-input="speedMode"]').inputValue(),'https');
 assert.equal(await page.locator('[data-suite-input="download"]').inputValue(),'https://speed.cloudflare.com/__down?bytes=8388608');
 await page.locator('[data-suite-input="download"]').fill('https://example.test/test.bin');
 await suiteRun();
 assert.deepEqual(JSON.parse((await lastMessage()).a[0]),{kind:'download',url:'https://example.test/test.bin',mb:8});
 await suiteDone('download',[{stage:'down',status:'partial',mbps:25,bytes:1048576,code:206,nativeCode:12002}]);
 await page.getByText('25 Mbps',{exact:true}).waitFor();
 await page.getByText(/Partial download/).waitFor();
 await suiteDone('download',[{stage:'down',status:'error',code:308,nativeCode:12156,redirectRefused:true}]);
 await page.getByText(/Enter the final HTTPS URL directly/).waitFor();
 await back();
 await page.locator('.sidebar [data-page="roaming"]').click();
 await page.locator('[data-action="roam-start"]').click();
 assert.deepEqual(await lastMessage(),{m:'startRoaming',a:['192.0.2.1',1000]});
 await page.evaluate(()=>{
  const id='roam';
  testHost.emit('onRoamEvent',{type:'start',id,target:'192.0.2.1',interval:1000,wallTime:Date.now()});
  testHost.emit('onRoamEvent',{type:'sample',id,t:50,connected:true,bssid:'02:50:00:00:00:01',ssid:'Test WLAN',rssi:-56});
  testHost.emit('onRoamEvent',{type:'sample',id,t:300,connected:true,bssid:'02:50:00:00:00:02',ssid:'Test WLAN',rssi:-57});
  testHost.emit('onRoamEvent',{type:'stop',id,t:350,reason:'Completed'});
 });
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('roam-last')).events[0].kind),'roam');
 await page.locator('.sidebar [data-page="professional"]').click();
 await page.locator('#windows-diagnostics summary').click();
 await page.locator('#windows-diagnostics .picker-button').first().click();
 await page.getByRole('option',{name:'DNS records',exact:true}).click();
 await page.locator('#windows-diagnostics input').first().fill('example.test');
 await page.locator('#windows-diagnostics button[type="submit"]').click();
 const request=await page.evaluate(()=>testHost.records.at(-1));
 assert.equal(request.m,'runProfessional');
 assert.deepEqual(JSON.parse(request.a[0]),{kind:'dns',target:'example.test',dnsType:'A'});
 await page.evaluate(()=>{
  testHost.emit('onProEvent',{type:'start',id:'fixture',kind:'dns'});
  testHost.emit('onProEvent',{type:'row',id:'fixture',kind:'dns',records:[{value:'192.0.2.1'}]});
  testHost.emit('onProEvent',{type:'done',id:'fixture',kind:'dns',reason:'Completed',code:0});
 });
 await page.locator('#windows-diagnostics pre').getByText(/192.0.2.1/).waitFor();
 await page.screenshot({path:path.join(output,'live-diagnostics-fixture.png')});
 const transfers=await page.evaluate(()=>{
  const head=testHost.records.length;
  Android.exportProject('日'.repeat(3495253)+'x');
  return testHost.records.slice(head);
 });
 assert.deepEqual(transfers[0],{m:'exportBegin',a:['json',10*1024*1024]});
 assert.equal(transfers.at(-1).m,'exportFinish');
 const payload=Buffer.concat(transfers.slice(1,-1).map(chunk=>{
  assert.equal(chunk.m,'exportChunk');
  const buf=Buffer.from(chunk.a[0],'base64');
  assert(buf.length<=384*1024);
  return buf;
 }));
 assert.equal(payload.toString(),'日'.repeat(3495253)+'x');
 const beforeTooLarge=await lastMessage();
 await page.evaluate(()=>Android.exportProject('日'.repeat(3495254)));
 assert.deepEqual(await lastMessage(),beforeTooLarge);
 await page.locator('[data-pro-tool="survey"]').first().click();
 await page.locator('[data-field-input="project"]').fill('Preview fieldwork');
 await page.locator('[data-field-action="new-project"]').click();
 await page.locator('[data-field-input="plan"]').fill('Fixture floor plan');
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator('[data-field-action="import-plan"]').click()]);
 await chooser.setFiles({name:'sample-plan.png',mimeType:'image/png',
  buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
 await page.locator('[data-field-map] img').waitFor();
 await page.locator('[data-field-input="web"]').fill('https://example.test/');
 await page.locator('[data-field-input="server"]').fill('192.168.0.4');
 await page.locator('[data-field-action="start-check"]').click();
 const site=JSON.parse((await page.evaluate(()=>testHost.records.at(-1))).a[0]);
 assert.equal(site.kind,'sitecheck');
 assert.equal(site.target,'192.0.2.1');
 assert.equal(site.lanServer,'192.168.0.4');
 assert.equal(site.url,'https://example.test/');
 await page.close();
 const ordinary=await browser.newPage();
 ordinary.on('pageerror',error=>errors.push(error.message));
 await ordinary.goto(base+'/app/index.html',{waitUntil:'domcontentloaded',timeout:90000});
 assert.equal(await ordinary.locator('.app-shell').isVisible(),false);
 assert.equal(await ordinary.evaluate(()=>typeof window.Android),'undefined');
 await ordinary.close();
}
async function visual(browser,base){
 let compared=0, different=0;
 for(const [width,height] of [[1280,800],[480,860]])for(const scene of
  [['overview','state=ok'],['channels','page=channels&band=5'],['networks','page=networks&noside=1'],['toolbox','page=professional']]){
  const capture=async prefix=>{
   const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,locale:'en-US'});
   page.on('pageerror',error=>errors.push(error.message));
   await page.clock.setFixedTime(new Date('2026-12-01T09:41:00Z'));
   await page.goto(base+'/'+prefix+'/preview.html?still=1&lang=en&theme=light&'+scene[1],{waitUntil:'domcontentloaded',timeout:90000});
   await page.evaluate(()=>document.fonts.ready);
   await page.waitForTimeout(800);
   assert.deepEqual(await page.evaluate(check.inPage),[],width+' '+scene[0]);
   const png=await page.screenshot({animations:'disabled'});
   await page.close();
   return png;
  };
  const actual=await capture('app');
  const route=path.join(output,scene[0]+'-'+width+'.png');
  fs.writeFileSync(route,actual);
  if(baseline){
   const reference=await capture('baseline');
   if(actual.equals(reference))compared++;
   else{
    const original=route.replace(/\.png$/,'-baseline.png');
    fs.writeFileSync(original,reference);
    const result=spawnSync('magick',['compare','-metric','AE','-fuzz','2%',original,route,'null:'],{encoding:'utf8'});
    assert(result.status===0||result.status===1,result.error?.message||result.stderr);
    const pixels=Number(result.stderr.trim().split(/\s+/)[0]);
    assert(pixels<=width*height*0.005,width+' '+scene[0]+' baseline differing pixels '+pixels);
    console.log('VISUAL_MINOR_PIXEL_DELTA '+width+' '+scene[0]+' '+pixels);
    different++;
   }
  }
 }
 console.log('VISUAL_VIEWS=8 BASELINE_IDENTICAL='+compared+' BASELINE_MINOR_DELTA='+different);
}
async function main(){
 fs.mkdirSync(output,{recursive:true});
 await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch();
  const base='http://127.0.0.1:'+service.address().port;
  await smoke(browser,base);
  await visual(browser,base);
  assert.deepEqual(errors,[]);
  console.log('WINDOWS_BROWSER_INTEGRATION_PASS');
 }finally{if(browser)await browser.close();service.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
