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
 await page.locator('.sidebar [data-page="networks"]').click();
 await page.getByText('Test WLAN',{exact:true}).first().waitFor();
 assert.equal(await page.evaluate(()=>WifiCore.security('[WINDOWS-PROTECTED-UNKNOWN]')),'Unknown');
 assert(!loaded.some(url=>url.includes('mock-bridge')||url.includes('preview.html')));
 await page.screenshot({path:path.join(output,'live-networks-fixture.png')});
 await page.locator('.sidebar [data-page="professional"]').click();
 assert.equal(await page.locator('[data-pro-tool="ssh"],[data-pro-tool="telnet"],[data-pro-tool="discovery"],[data-page="roaming"]').count(),0);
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
 await page.evaluate(()=>Android.runProfessional(JSON.stringify({kind:'sitecheck',target:'192.0.2.1',count:5,timeout:800,lanServer:'ignored'})));
 assert.deepEqual(JSON.parse((await page.evaluate(()=>testHost.records.at(-1))).a[0]),
  {kind:'sitecheck',target:'192.0.2.1',count:5,timeout:800});
 await page.locator('[data-pro-tool="survey"]').first().click();
 await page.locator('[data-field-input="project"]').fill('Preview fieldwork');
 await page.locator('[data-field-action="new-project"]').click();
 await page.locator('[data-field-input="plan"]').fill('Fixture floor plan');
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator('[data-field-action="import-plan"]').click()]);
 await chooser.setFiles({name:'sample-plan.png',mimeType:'image/png',
  buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
 await page.locator('[data-field-map] img').waitFor();
 await page.locator('[data-field-action="start-check"]').click();
 const site=JSON.parse((await page.evaluate(()=>testHost.records.at(-1))).a[0]);
 assert.equal(site.kind,'sitecheck');
 assert.equal(site.target,'192.0.2.1');
 assert(!('lanServer' in site));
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
