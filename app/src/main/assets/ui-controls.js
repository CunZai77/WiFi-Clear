// In-app pickers and confirmations.
// A WebView draws the popup of a native <select> and window.confirm() with the system's own widgets (on most phones a
// white box with teal radio buttons), and neither can be styled. Every <select> on the page therefore gets a button in
// the app's style next to it; the button opens a centred list (a second modal dialog, so it also works on top of the
// sheet). The <select> itself stays in the DOM, hidden, and keeps the value: choosing an option sets it and fires the
// same input and change events a native choice fires, so the code that renders and reads the selects is unchanged.
(function(root){
 'use strict';
 const doc=root.document;
 const T=(k,p)=>root.WifiI18n?root.WifiI18n.t(k,p):k;
 let dialog=null,current=null,confirmDone=null,serial=0;

 function ensure(){
  if(dialog)return dialog;
  dialog=doc.createElement('dialog');dialog.id='ui-dialog';dialog.className='ui-dialog';
  dialog.addEventListener('close',()=>{const c=current,done=confirmDone;current=null;confirmDone=null;if(done)done(dialog.returnValue==='ok');if(c&&c.button&&c.button.isConnected)c.button.focus();});
  // A tap on the backdrop lands on the dialog element itself.
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close('cancel');});
  dialog.addEventListener('keydown',onKey);
  doc.body.appendChild(dialog);
  return dialog;
 }
 function text(el){return el?String(el.textContent||'').replace(/\s+/g,' ').trim():'';}
 // The visible name of a select: aria-label, aria-labelledby, or the text of its <label> without the options.
 function labelOf(select){
  if(select.getAttribute('aria-label'))return select.getAttribute('aria-label');
  const by=select.getAttribute('aria-labelledby');if(by)return by.split(/\s+/).map(id=>text(doc.getElementById(id))).filter(Boolean).join(' ');
  const label=select.closest('label');if(!label)return '';
  const copy=label.cloneNode(true);copy.querySelectorAll('select,button,.picker-button').forEach(n=>n.remove());return text(copy);
 }
 function sync(select){
  const b=select._pickerButton;if(!b)return;
  const o=select.options[select.selectedIndex];
  const value=b.querySelector('.picker-value');value.textContent=o?o.textContent:'';
  if(o&&o.lang)value.lang=o.lang;else value.removeAttribute('lang');
  b.disabled=select.disabled;
 }
 function enhance(select){
  if(select._pickerButton||select.multiple)return;
  const b=doc.createElement('button');b.type='button';
  b.className=('picker-button '+select.className).trim();
  b.setAttribute('aria-haspopup','listbox');
  for(const a of ['aria-label','aria-labelledby'])if(select.hasAttribute(a))b.setAttribute(a,select.getAttribute(a));
  b.innerHTML='<span class="picker-value"></span><span class="picker-chevron" aria-hidden="true"></span>';
  // Before the select, so a surrounding <label> labels (and activates) the button.
  select.parentNode.insertBefore(b,select);
  select.classList.add('native-select');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
  select._pickerButton=b;b._select=select;
  b.addEventListener('click',e=>{e.preventDefault();open(select);});
  sync(select);
 }
 function scan(node){
  if(!node||node.nodeType!==1)return;
  if(node.tagName==='SELECT')enhance(node);else node.querySelectorAll('select').forEach(enhance);
 }
 function option(o,index,selected){
  const li=doc.createElement('li');li.id='ui-option-'+(++serial);li.setAttribute('role','option');li.dataset.index=index;li.tabIndex=-1;
  li.setAttribute('aria-selected',String(selected));if(o.disabled)li.setAttribute('aria-disabled','true');if(o.lang)li.lang=o.lang;
  li.innerHTML='<span class="ui-option-text"></span><span class="ui-option-mark" aria-hidden="true"></span>';li.firstChild.textContent=o.textContent;
  li.addEventListener('click',()=>{if(!o.disabled)choose(index);});
  return li;
 }
 function open(select){
  if(select.disabled)return;
  const d=ensure();if(d.open)d.close('cancel');
  current={select,button:select._pickerButton};
  d.className='ui-dialog ui-picker';d.innerHTML='';d.returnValue='';d.setAttribute('aria-labelledby','ui-picker-title');
  const head=doc.createElement('div');head.className='ui-dialog-head';
  const title=doc.createElement('h2');title.id='ui-picker-title';title.textContent=labelOf(select);head.appendChild(title);
  const close=doc.createElement('button');close.type='button';close.className='icon-button ui-dialog-close';close.setAttribute('aria-label',T('sheet.close'));close.textContent='✕';close.addEventListener('click',()=>d.close('cancel'));head.appendChild(close);
  d.appendChild(head);
  const list=doc.createElement('ul');list.className='ui-options';list.setAttribute('role','listbox');list.setAttribute('aria-labelledby','ui-picker-title');
  // select.options counts options inside optgroups too, so its index is the option's selectedIndex.
  const options=Array.from(select.options);
  for(const child of Array.from(select.children)){
   if(child.tagName==='OPTGROUP'){const g=doc.createElement('li');g.className='ui-optgroup';g.setAttribute('role','presentation');g.textContent=child.label;list.appendChild(g);for(const o of Array.from(child.children)){const i=options.indexOf(o);list.appendChild(option(o,i,i===select.selectedIndex));}}
   else if(child.tagName==='OPTION'){const i=options.indexOf(child);list.appendChild(option(child,i,i===select.selectedIndex));}
  }
  d.appendChild(list);
  d.showModal();
  const start=list.querySelector('[aria-selected="true"]')||enabled()[0];
  if(start){start.focus();start.scrollIntoView({block:'nearest'});}
 }
 function enabled(){return dialog?Array.from(dialog.querySelectorAll('[role="option"]:not([aria-disabled="true"])')):[];}
 function choose(index){
  const c=current;if(!c)return;const s=c.select;
  if(s.selectedIndex!==index){s.selectedIndex=index;sync(s);s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));}
  dialog.close('ok');
 }
 function onKey(e){
  if(!current)return;
  const items=enabled();if(!items.length)return;
  const at=items.indexOf(doc.activeElement);let next=-1;
  if(e.key==='ArrowDown')next=Math.min(items.length-1,at+1);
  else if(e.key==='ArrowUp')next=at<0?0:Math.max(0,at-1);
  else if(e.key==='Home')next=0;else if(e.key==='End')next=items.length-1;
  else if((e.key==='Enter'||e.key===' ')&&at>=0){e.preventDefault();choose(Number(items[at].dataset.index));return;}
  else if(e.key.length===1&&/\S/.test(e.key)){const k=e.key.toLowerCase(),order=items.slice(at+1).concat(items.slice(0,at+1));const hit=order.find(li=>text(li).toLowerCase().startsWith(k));if(hit)next=items.indexOf(hit);}
  if(next>=0){e.preventDefault();items[next].focus();items[next].scrollIntoView({block:'nearest'});}
 }
 // Replaces window.confirm(): resolves true when the user confirms. opts.confirm names the action (required).
 function confirm(message,opts){
  opts=opts||{};
  const d=ensure();if(d.open)d.close('cancel');
  d.className='ui-dialog ui-confirm';d.innerHTML='';d.returnValue='';
  d.setAttribute('aria-labelledby','ui-confirm-text');
  const p=doc.createElement('p');p.id='ui-confirm-text';p.className='ui-confirm-text';p.textContent=message;d.appendChild(p);
  const actions=doc.createElement('div');actions.className='sheet-actions ui-confirm-actions';
  const ok=doc.createElement('button');ok.type='button';ok.className=opts.danger?'danger':'primary';ok.textContent=opts.confirm;
  const cancel=doc.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent=opts.cancel||T('common.cancel');
  ok.addEventListener('click',()=>d.close('ok'));cancel.addEventListener('click',()=>d.close('cancel'));
  actions.appendChild(cancel);actions.appendChild(ok);d.appendChild(actions);
  return new Promise(resolve=>{confirmDone=resolve;d.showModal();cancel.focus();});
 }
 // For the Android back key: closes the picker or confirmation if one is open.
 function closeOpen(){if(dialog&&dialog.open){dialog.close('cancel');return true;}return false;}

 // Programmatic changes (select.value = x) do not fire events; keep the button text in step with them.
 const proto=root.HTMLSelectElement&&root.HTMLSelectElement.prototype;
 for(const prop of ['value','selectedIndex']){
  const desc=proto&&Object.getOwnPropertyDescriptor(proto,prop);
  if(desc&&desc.set&&desc.configurable)Object.defineProperty(proto,prop,{configurable:true,enumerable:desc.enumerable,get(){return desc.get.call(this);},set(v){desc.set.call(this,v);if(this._pickerButton)sync(this);}});
 }
 function start(){
  scan(doc.body);
  new MutationObserver(records=>{
   for(const r of records){
    if(r.type==='childList'){r.addedNodes.forEach(scan);const s=r.target.closest&&r.target.closest('select');if(s)sync(s);}
    else if(r.type==='attributes'){const s=r.target.tagName==='SELECT'?r.target:r.target.closest&&r.target.closest('select');if(s)sync(s);}
   }
  }).observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','selected']});
  // body.dialog-open while any dialog is open: the page stops scrolling and the tab bar and action bar step back
  // (a class, because :has() is missing from older WebViews).
  const opened=()=>doc.body.classList.toggle('dialog-open',!!doc.querySelector('dialog[open]'));
  new MutationObserver(opened).observe(doc.body,{subtree:true,attributes:true,attributeFilter:['open']});opened();
 }
 if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',start);else start();
 root.WifiUI={confirm,closeOpen,enhance,sync,_labelOf:labelOf};
})(typeof window!=='undefined'?window:this);
