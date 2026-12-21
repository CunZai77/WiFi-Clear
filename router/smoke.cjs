const pw=require("playwright"),fs=require("fs"),assert=require("node:assert/strict");
(async()=>{
 const browser=await pw.chromium.launch({executablePath:process.env.CHROME});
 try {
 const page=await browser.newPage({locale:"zh-CN",viewport:{width:1320,height:900}});
 const errors=[];
 page.on("pageerror",err=>errors.push(String(err)));
 page.on("console",msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,150))});
 const root=(process.env.ROUTER_STAGE||"build/webtest")+"/www/luci-static/resources/wificlear/";
 let wired=false;
 const queries=[];
 let exit={ip:'203.0.113.42',location:'美国 · 加利福尼亚州 · 洛杉矶',isp:'Example Networks',source:'ipify',provider:'ipwho.is',status:'ok'};
 const radio={active:true,dev:'rax0',ssid:'Office Wi-Fi',frequency:5180,channel:36,width:80,bssid:'02:00:00:00:00:01',auth:'WPA2',phy:'ax',clients:[{mac:'02:00:00:00:00:02',rssi:-64,rxSpeed:720,txSpeed:144}]};
 radio.clients[0].name='Studio Phone';
 radio.clients.push({mac:'02:00:00:00:00:04',name:'Studio Tablet',rssi:-52,rxSpeed:432,txSpeed:216});
 const second={...radio,dev:'ra0',ssid:'Workshop',frequency:2412,width:20,channel:1,bssid:'02:00:00:00:00:05',clients:[]};
 const state={model:"GL.iNet GL-MT6000",lan:'192.168.1.1',dns:['192.168.1.1'],gateway:'192.0.2.1',wan:true,radios:[radio,second],iperf:false,curl:true};
 await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}</style><script>window.L={env:{sessionid:"fake",token:"test"},url:p=>"/"+p}</script><iframe style="border:0;width:100%;height:100vh" src="/index.html"></iframe>'});
   if(url.pathname==='/cgi-bin/wifi-clear'){
     const q=req.postDataJSON();
     if(q.action==='ipquery'){
       queries.push(q);
       return route.fulfill({json:exit});
     }
     const data={snapshot:wired?{...state,radios:[]}:state,devices:{neighbors:[{ip:'192.168.1.41',mac:'02:00:00:00:00:02',observed:true}]},ping:{sent:true,status:'ok',ms:4},scan:{networks:[{ssid:'Cafe',frequency:2412,rssi:-55,bssid:'02:00:00:00:00:03',capabilities:'WPA2'}]}};
     return route.fulfill({json:data[q.action]||{}});
   }
   const file=root+url.pathname.slice(1);
   if(!fs.existsSync(file))return route.abort();
   return route.fulfill({path:file});
 });
 let at=Date.parse('2026-12-01T09:40:00');
 await page.clock.setFixedTime(new Date(at));
 await page.goto("http://test.invalid/");
 page.on('dialog',d=>d.accept());
 const f=page.frames()[1];page.setDefaultTimeout(3000);
 await f.waitForTimeout(700);
 assert.match(await f.locator('body').innerText(), /Office Wi-Fi/);
 assert.equal(await f.locator('.router-client').count(),2);
 await f.locator('.router-client').last().click();
 assert.match(await f.locator('.hero .console-value').innerText(),/52/);
 await f.locator('#router-radio-tabs button').last().click();
 assert.equal(await f.locator('.router-client').count(),0);
 assert.match(await f.locator('.ov-head').innerText(),/Workshop/);
 await f.locator('#router-radio-tabs button').first().click();
 await page.setViewportSize({width:960,height:900});
 await page.emulateMedia({colorScheme:'dark'});
 await f.waitForTimeout(180);
 assert.equal(await f.evaluate(()=>document.body.scrollWidth-innerWidth),0);
 await page.screenshot({path:'build/tablet.png'});
 await page.emulateMedia({colorScheme:'light'});
 await page.setViewportSize({width:1280,height:1042});
 // Use a minute of simulated samples for the signal curve in the README.
 for(const rssi of [-62,-63,-66,-64,-64,-65,-67,-63,-62,-62,-65,-64,-65,-67,-65,-64]){
    at+=4000;
    await page.clock.setFixedTime(new Date(at));
    radio.clients[0].rssi=rssi;
    await f.evaluate(()=>Android.refresh());
 }
 await f.waitForTimeout(300);
 await f.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:'build/desktop.png'});
 await page.setViewportSize({width:1440,height:922});
 await f.locator('#scan-button').click();
 await f.waitForTimeout(200);
 await f.locator('nav [data-page="networks"]').click();
 assert.equal(await f.getByText('Cafe',{exact:true}).count(),1);
 await f.locator('nav [data-page="professional"]').click();
 console.log('tools',await f.locator('[data-pro-tool]').evaluateAll(els=>els.map(n=>n.dataset.proTool)));
 await page.screenshot({path:'build/tools.png'});
 const all=await f.locator('[data-pro-tool]').evaluateAll(els=>els.map(n=>n.dataset.proTool));
 assert.equal(all.length,24);
 for(const tool of all){
    await f.locator('[data-pro-tool="'+tool+'"]').first().evaluate(n=>n.click());
    await f.waitForTimeout(68);
    const t=await f.locator('#content').innerText();
    assert.ok(t.length, tool);
    assert.doesNotMatch(t,/Windows|MSYS2/);
    if(tool==='discovery'){
        await f.locator('[data-extra-action="discover"]').first().click();
        await f.waitForTimeout(150);
        assert.match(await f.locator('#content').innerText(), /192\.168\.1\.41/);
    }
    await f.evaluate(()=>appBack());
    await f.waitForTimeout(40);
 }
 assert.equal(queries.length,0,'opening the tool must not contact IP services');
 await f.locator('[data-pro-tool="publicip"]').first().click();
 const ipTool=f.locator('.router-ip');
 const query=async()=>{
    await ipTool.locator('[data-suite-action="run"]').click();
    await ipTool.getByText(exit.ip,{exact:true}).first().waitFor();
 };
 await query();
 assert.equal(queries[0].lang,'zh-CN');
 assert.equal(queries[0].target,undefined);
 for(const section of ['.tool-console','.suite-output']){
    const text=await ipTool.locator(section).innerText();
    for(const field of [exit.ip,exit.isp,exit.location,'ipify + ipwho.is'])assert.ok(text.includes(field),text);
 }
 await f.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:'build/router-public-ip.png'});
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({colorScheme:'dark'});
 exit={ip:'2001:db8:abcd:1234:5678:6789:abcd:ffff',status:'ok',source:'ipify'};
 await query();
 const fallback=await ipTool.innerText();
 assert.match(fallback,/归属地暂不可用/);
 assert.doesNotMatch(fallback,/洛杉矶|Example Networks|undefined|null/);
 assert.equal(await f.evaluate(()=>document.body.scrollWidth-innerWidth),0);
 exit={...exit,ip:'203.0.113.78',location:'<b>Sample</b>',isp:'<img src=x>',provider:'ipwho.is'};
 await query();
 assert.equal(await ipTool.locator('img').count(),0);
 assert.ok((await ipTool.innerText()).includes('<b>Sample</b>'));
 await page.emulateMedia({colorScheme:'light'});
 await page.setViewportSize({width:1320,height:900});
 await f.evaluate(()=>appBack());
 await f.locator('[data-pro-tool="ping"]').first().click();
 await f.locator('[data-suite-action="run"]').first().click();
 await f.waitForTimeout(250);
 assert.match(await f.locator('#content').innerText(),/4 ms/);
 await f.evaluate(()=>Android.stopSuite());
 await f.locator('nav [data-page="overview"]').click();
 await page.setViewportSize({width:390,height:844});
 await f.waitForTimeout(300);
 assert.equal(await f.evaluate(()=>document.body.scrollWidth-innerWidth),0);
 await page.screenshot({path:'build/mobile.png'});
 wired=true;
 await f.evaluate(()=>Android.refresh());
 assert.match(await f.locator('#content').innerText(),/路由器 WAN/);
 assert.equal(await f.locator('#scan-button').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('router browser smoke passed');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
