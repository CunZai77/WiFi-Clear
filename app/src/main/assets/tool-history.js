(function(root){'use strict';
const key='tool-history-v1';
function read(){try{const a=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(a)?a.filter(r=>r&&r.id&&r.tool).slice(-150):[];}catch(e){return [];}}
function clean(value){return JSON.parse(JSON.stringify(value,(k,v)=>['password','line','terminal','fingerprintCandidate'].includes(k)?undefined:v));}
function add(tool,payload,id){const a=read(),r={id:id||tool+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),tool,time:Date.now(),payload:clean(payload)};const next=a.filter(x=>x.id!==r.id);next.push(r);try{localStorage.setItem(key,JSON.stringify(next.slice(-150)));return r;}catch(e){root.dispatchEvent?.(new CustomEvent('history-error'));return null;}}
function use(tool){try{const old=JSON.parse(localStorage.getItem('tool-recent-v1')||'[]');localStorage.setItem('tool-recent-v1',JSON.stringify([{tool,time:Date.now()},...(Array.isArray(old)?old:[]).filter(x=>x.tool!==tool)].slice(0,30)));}catch(e){}}
function recent(){try{return JSON.parse(localStorage.getItem('tool-recent-v1')||'[]');}catch(e){return [];}}
function html(title,escape){const rows=read().slice().reverse();return '<section class="card tool-history"><h2>工具历史 <small>'+rows.length+' 条</small></h2><details><summary>最近使用的工具</summary>'+recent().map(r=>'<p>'+escape(title(r.tool)||r.tool)+' · '+escape(new Date(r.time).toLocaleString('zh-CN'))+' · 已打开</p>').join('')+'</details><p>完成、停止和计算结果自动同步到本机；密码、命令输入与终端输出不记录。</p>'+rows.slice(0,30).map(r=>'<details class="pro-record"><summary>'+escape(title(r.tool)||r.tool)+' · '+escape(new Date(r.time).toLocaleString('zh-CN'))+(r.payload.demo?' · 示例':'')+'</summary><pre class="history-json">'+escape(JSON.stringify(r.payload,null,2))+'</pre></details>').join('')+(rows.length?'':'<p>完成一次工具测试后，这里会自动出现记录。</p>')+'</section>';}
function remove(id){try{localStorage.setItem(key,JSON.stringify(read().filter(r=>r.id!==id)));return true;}catch(e){return false;}}
root.WifiToolHistory={read,add,clean,html,use,recent,remove};
})(globalThis);
