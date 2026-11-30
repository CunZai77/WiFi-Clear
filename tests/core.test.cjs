const assert=require('node:assert/strict');
const C=require('../app/src/main/assets/core.js');
let count=0;function test(name,f){f();count++;console.log('PASS '+name);}
test('2.4GHz channels and channel14 exception',()=>{assert.equal(C.channel(2412),1);assert.equal(C.channel(2472),13);assert.equal(C.channel(2484),14);assert.equal(C.channel(2413),null);});
test('5GHz and 6GHz use separate frequency formulas',()=>{assert.equal(C.channel(5180),36);assert.equal(C.channel(5745),149);assert.equal(C.channel(5955),1);assert.equal(C.channel(5935),2);assert.equal(C.channel(7115),233);});
test('unknown frequency stays unknown',()=>{assert.equal(C.band(0),null);assert.equal(C.channel(0),null);});
test('RSSI threshold boundaries and invalid readings',()=>{assert.equal(C.quality(-50).label,'很强');assert.equal(C.quality(-51).label,'良好');assert.equal(C.quality(-70).label,'一般');assert.equal(C.quality(-80).label,'偏弱');assert.equal(C.quality(-81).label,'很弱');assert.equal(C.quality(-127).label,'待获取');assert.equal(C.quality(null).percent,0);});
test('security classifications include WPA3 transition and OWE',()=>{assert.equal(C.security('[WPA2-PSK][SAE]'),'WPA2 / WPA3');assert.equal(C.security('[SAE]'),'WPA3');assert.equal(C.security('[OWE]'),'增强开放');assert.equal(C.security('[EAP]'),'企业认证');assert.equal(C.security('[ESS]'),'开放网络');});
test('wide channel uses center frequency not primary',()=>{assert.deepEqual(C.spans({frequency:5180,center0:5210,width:80}),[[5170,5250]]);});
test('80+80 has two distinct frequency spans',()=>{assert.deepEqual(C.spans({frequency:5180,center0:5210,center1:5775,width:8080}),[[5170,5250],[5735,5815]]);});
test('320 MHz width supported',()=>assert.deepEqual(C.spans({frequency:5955,center0:6105,width:320}),[[5945,6265]]));
test('overlap excludes connected BSSID not all matching SSIDs',()=>{const n=[{bssid:'a',frequency:2412,width:20,rssi:-40},{bssid:'b',frequency:2412,width:20,rssi:-60}];assert(C.overlapScore(2412,n,'a')>0);assert(C.overlapScore(2412,n,'a')<C.overlapScore(2412,n));assert.equal(C.overlapScore(2462,n),0);});
test('no recommendation without recent evidence',()=>{assert.deepEqual(C.recommendations([],'2.4'),[]);assert.deepEqual(C.recommendations([{frequency:2412,rssi:-45,bssid:'a',ageMs:130000}],'2.4'),[]);});
test('2.4 GHz ranks clear channels ahead of strong overlap',()=>{const ranked=C.recommendations([{frequency:2412,rssi:-40,bssid:'a',width:20,ageMs:0}],'2.4');assert.equal(ranked[0].channel,6);assert.equal(ranked[2].channel,1);});
test('5GHz candidates limited to observed primary channels',()=>{assert.deepEqual(C.recommendations([{frequency:5180,rssi:-50,bssid:'a',width:20,ageMs:0}],'5').map(n=>n.channel),[36]);});
test('recommendations include neighbor evidence and exclude current BSSID',()=>{const list=[{frequency:2412,rssi:-40,bssid:'self',width:20,ageMs:0},{frequency:2437,rssi:-75,bssid:'weak',width:20,ageMs:0},{frequency:2462,rssi:-60,bssid:'strong',width:20,ageMs:0}],rank=C.recommendations(list,'2.4','self'),one=rank.find(n=>n.channel===1),six=rank.find(n=>n.channel===6),eleven=rank.find(n=>n.channel===11);assert.equal(one.neighborCount,0);assert.equal(one.strongestRssi,null);assert.equal(six.neighborCount,1);assert.equal(six.strongCount,0);assert.equal(six.strongestRssi,-75);assert.equal(eleven.neighborCount,1);assert.equal(eleven.strongCount,1);});
test('untrusted SSID escaped before rendering',()=>assert.equal(C.escape('<img src=x onerror="x">&'), '&lt;img src=x onerror=&quot;x&quot;&gt;&amp;'));
console.log(`CORE_TESTS_OK ${count}/${count}`);
