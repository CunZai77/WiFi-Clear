/* ES5-only runtime compatibility for older Android System WebView builds. */
(function(window){
 'use strict';
 var define=function(object,name,value){try{Object.defineProperty(object,name,{value:value,writable:true,configurable:true});}catch(error){object[name]=value;}};
 if(!window.globalThis)define(window,'globalThis',window);
 if(!Array.prototype.at)define(Array.prototype,'at',function(index){var length=this.length>>>0,at=Number(index)||0;at=Math.trunc?Math.trunc(at):at<0?Math.ceil(at):Math.floor(at);if(at<0)at+=length;return at>=0&&at<length?this[at]:undefined;});
 if(!Array.prototype.findLast)define(Array.prototype,'findLast',function(callback,thisArg){for(var i=this.length-1;i>=0;i--)if(callback.call(thisArg,this[i],i,this))return this[i];return undefined;});
 if(!Array.prototype.findLastIndex)define(Array.prototype,'findLastIndex',function(callback,thisArg){for(var i=this.length-1;i>=0;i--)if(callback.call(thisArg,this[i],i,this))return i;return -1;});
 if(!Object.hasOwn)define(Object,'hasOwn',function(object,key){return Object.prototype.hasOwnProperty.call(Object(object),key);});
 if(!String.prototype.replaceAll)define(String.prototype,'replaceAll',function(search,replacement){if(search instanceof RegExp){if(!search.global)throw new TypeError('replaceAll requires a global RegExp');return this.replace(search,replacement);}return this.split(String(search)).join(String(replacement));});
 // Keep live readings usable when the full interface cannot start on an OEM WebView.
 window.startBasicWifiView=function(){
   var doc=window.document, content=doc.getElementById('content');
   if(!content || content.children.length || !window.Android)return;
   function node(tag,text){
     var element=doc.createElement(tag);
     element.textContent=text;
     return element;
   }
   doc.querySelector('.sidebar').style.display='none';
   // Keep the scan button in the top bar; hide the actions the basic view cannot serve.
   var extras=doc.querySelectorAll('.top-actions .icon-button,.top-actions .mode-badge');
   for(var e=0;e<extras.length;e++)extras[e].style.display='none';
   doc.getElementById('page-title').textContent='连接概览';
   doc.getElementById('page-subtitle').textContent='基础视图 · 更新系统 WebView 后可使用完整工具。';
   doc.getElementById('scan-label').textContent='刷新扫描';
   doc.querySelector('[data-action="scan"]').onclick=function(){window.Android.scan();};
   var card=node('section','');card.className='card';content.appendChild(card);
   window.onNativeData=function(data){
     var current=data.connection||{},networks=data.networks||[];
     card.textContent='';
     card.appendChild(node('h2',current.connected?(current.ssid||'Wi-Fi 已连接'):'当前未连接 Wi-Fi'));
     if(current.connected){
       card.appendChild(node('p','信号强度　'+(typeof current.rssi==='number'?current.rssi+' dBm':'待获取')));
       card.appendChild(node('p','连接速率　'+(current.linkSpeed>0?current.linkSpeed+' Mbps':'待获取')));
     }
     var list=node('section','');list.className='nearby-summary';
     list.appendChild(node('h3','附近网络 · '+networks.length));
     if(!data.permission){
       var grant=node('button','开启扫描权限');grant.className='secondary';
       grant.onclick=function(){window.Android.requestPermissions();};list.appendChild(grant);
     }else if(!networks.length){list.appendChild(node('p','暂无扫描结果'));}
     for(var i=0;i<networks.length;i++){
       var n=networks[i];
       list.appendChild(node('p',(n.ssid||'隐藏网络')+'　'+n.rssi+' dBm'));
     }
     card.appendChild(list);
     doc.getElementById('update-time').textContent='最近读取　'+new Date().toLocaleTimeString();
   };
   window.appBack=function(){window.Android.minimize();};
   window.Android.refresh();
 };
})(window);
