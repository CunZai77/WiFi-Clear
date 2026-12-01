/* ES5-only runtime compatibility for older Android System WebView builds. */
(function(window){
 'use strict';
 var T=function(key,params){return window.WifiI18n?window.WifiI18n.t(key,params):'';};
 var define=function(object,name,value){try{Object.defineProperty(object,name,{value:value,writable:true,configurable:true});}catch(error){object[name]=value;}};
 if(!window.globalThis)define(window,'globalThis',window);
 if(!Array.prototype.at)define(Array.prototype,'at',function(index){var length=this.length>>>0,at=Number(index)||0;at=Math.trunc?Math.trunc(at):at<0?Math.ceil(at):Math.floor(at);if(at<0)at+=length;return at>=0&&at<length?this[at]:undefined;});
 if(!Array.prototype.findLast)define(Array.prototype,'findLast',function(callback,thisArg){for(var i=this.length-1;i>=0;i--)if(callback.call(thisArg,this[i],i,this))return this[i];return undefined;});
 if(!Array.prototype.findLastIndex)define(Array.prototype,'findLastIndex',function(callback,thisArg){for(var i=this.length-1;i>=0;i--)if(callback.call(thisArg,this[i],i,this))return i;return -1;});
 if(!Object.hasOwn)define(Object,'hasOwn',function(object,key){return Object.prototype.hasOwnProperty.call(Object(object),key);});
 if(!String.prototype.replaceAll)define(String.prototype,'replaceAll',function(search,replacement){if(search instanceof RegExp){if(!search.global)throw new TypeError('replaceAll requires a global RegExp');return this.replace(search,replacement);}return this.split(String(search)).join(String(replacement));});
 // Keep live readings usable when the full interface cannot start on an OEM WebView.
 window.startBasicWifiView=function(){
  if(window.WifiI18n)window.WifiI18n.translateDom();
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
   doc.getElementById('page-title').textContent=T('nav.overview');
   doc.getElementById('page-subtitle').textContent=T('compat.basicView');
   doc.getElementById('scan-label').textContent=T('scan.refresh');
   doc.querySelector('[data-action="scan"]').onclick=function(){window.Android.scan();};
   var card=node('section','');card.className='card';content.appendChild(card);
   window.onNativeData=function(data){
     var current=data.connection||{},networks=data.networks||[];
     card.textContent='';
     card.appendChild(node('h2',current.connected?(current.ssid||T('compat.connected')):T('common.wifiNotConnected')));
     if(current.connected){
       card.appendChild(node('p',T('compat.signal',{rssi:typeof current.rssi==='number'?current.rssi+' dBm':T('common.pending')})));
       card.appendChild(node('p',T('compat.linkSpeed',{linkSpeed:current.linkSpeed>0?current.linkSpeed+' Mbps':T('common.pending')})));
     }
     var list=node('section','');list.className='nearby-summary';
     list.appendChild(node('h3',T('compat.nearby',{length:networks.length})));
     if(!data.permission){
       var grant=node('button',T('compat.allowScan'));grant.className='secondary';
       grant.onclick=function(){window.Android.requestPermissions();};list.appendChild(grant);
     }else if(!networks.length){list.appendChild(node('p',T('compat.noResults')));}
     for(var i=0;i<networks.length;i++){
       var n=networks[i];
       list.appendChild(node('p',(n.ssid||T('common.hiddenNetwork'))+'　'+n.rssi+' dBm'));
     }
     card.appendChild(list);
     doc.getElementById('update-time').textContent=T('compat.lastRead',{toLocaleTimeString:window.WifiI18n?window.WifiI18n.time(new Date()):new Date().toLocaleTimeString()});
   };
   window.appBack=function(){window.Android.minimize();};
   window.Android.refresh();
 };
})(window);
