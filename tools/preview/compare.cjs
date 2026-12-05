// Side-by-side page: each approved design screen next to the real app in the same state.
// Usage: node tools/preview/compare.cjs <design-dir> <preview-dir>
// <design-dir> holds the eight approved screens (01-home.html … 08-home-dark.html) with their fonts/ and style-assets/
// folders; they are copied into <preview-dir>/design so the page is self-contained. <preview-dir> is the output of build.cjs.
'use strict';
const fs=require('fs'),path=require('path');
const [designDir,outDir]=process.argv.slice(2).map(p=>path.resolve(p));
if(!designDir||!outDir)throw new Error('usage: compare.cjs <design-dir> <preview-dir>');
function copyTree(a,b){fs.mkdirSync(b,{recursive:true});for(const e of fs.readdirSync(a,{withFileTypes:true})){const x=path.join(a,e.name),y=path.join(b,e.name);if(e.isDirectory())copyTree(x,y);else fs.copyFileSync(x,y);}}
const target=path.join(outDir,'design');fs.rmSync(target,{recursive:true,force:true});fs.mkdirSync(target,{recursive:true});
for(const e of fs.readdirSync(designDir,{withFileTypes:true}))if(e.isDirectory()||/^0\d-.*\.html$/.test(e.name))e.isDirectory()?copyTree(path.join(designDir,e.name),path.join(target,e.name)):fs.copyFileSync(path.join(designDir,e.name),path.join(target,e.name));
const base='signal=good&lang=zh-CN&theme=light';
const pairs=[
 ['01-home.html','连接概览',base],
 ['02-channels.html','信道分析 · 5 GHz',base+'&page=channels&band=5'],
 ['03-networks.html','附近网络',base+'&page=networks'],
 ['04-tools.html','专业工具',base+'&page=professional&history=1'],
 ['05-ping.html','Ping 测试',base+'&page=professional&tool=ping&run=1&series=long'],
 ['06-speed-picker.html','网速测试 · 选择框',base+'&page=professional&tool=speedtest&click='+encodeURIComponent('#content .picker-button')],
 ['07-offline.html','未连接',base.replace('signal=good','signal=none')],
 ['08-home-dark.html','连接概览 · 深色',base.replace('theme=light','theme=dark')]];
const fig=(src,label)=>`<figure><figcaption>${label}</figcaption><div class="fr"><iframe src="${src}" title="${label}" loading="lazy"></iframe></div></figure>`;
const rows=pairs.filter(([f])=>fs.existsSync(path.join(target,f))).map(([f,t,q])=>`<section><h2>${t}</h2><div class="pair">${fig('design/'+f,'设计稿')}${fig('app/index.html?'+q,'App 实际效果')}</div></section>`).join('');
fs.writeFileSync(path.join(outDir,'compare.html'),`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>设计稿对照</title>
<style>:root{color-scheme:light dark}body{margin:0;background:#E4E6E4;color:#141c17;font:14px/1.45 system-ui,'PingFang SC','Noto Sans SC',sans-serif}@media(prefers-color-scheme:dark){body{background:#151816;color:#eef3ef}}
header{padding:20px 16px 4px;text-align:center}header p{margin:6px 0 0;opacity:.7}section{padding:18px 16px 8px}h2{font-size:16px;margin:0 0 10px;text-align:center}
.pair{display:flex;flex-wrap:wrap;justify-content:center;gap:20px}figure{margin:0}figcaption{font-weight:600;margin-bottom:8px;opacity:.75}
.fr{width:calc(390px*var(--s,1));height:calc(844px*var(--s,1));border-radius:calc(36px*var(--s,1));overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.14),0 14px 36px rgba(0,0,0,.18);background:#fff}
iframe{width:390px;height:844px;border:0;display:block;transform:scale(var(--s,1));transform-origin:0 0}</style></head><body>
<header><b>WiFi 明白 · 设计稿与 App 对照</b><p>左：批准的设计稿；右：真实界面在同一状态（浏览器预览，模拟数据）。</p></header>${rows}
<script>(function(){function f(){var w=document.documentElement.clientWidth,s=w>=840?1:Math.min(1,(w-32)/390);document.documentElement.style.setProperty('--s',s.toFixed(4));}f();addEventListener('resize',f);})();</script></body></html>`);
console.log('COMPARE_OK '+path.join(outDir,'compare.html'));
