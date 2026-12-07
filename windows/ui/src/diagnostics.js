/* Windows-only entry points for native diagnostics that the Android toolbox doesn't expose. */
(function(){
 'use strict';
 if(!window.chrome?.webview || !window.Android)return;
 const options=[['ipconfig','win.diag.ip'],['route','win.diag.route'],['dns','win.diag.dns'],['tcp','win.diag.tcp'],['neighbors','win.diag.neighbors']];
 const T=key=>WifiI18n.t(key);
 const terminalKinds=['ssh','telnet'];
 const originalSuite=window.WifiSuiteUI.create;
 window.WifiSuiteUI.create=function(env){
  const suite=originalSuite(env);
  const E=WifiCore.escape;
  const values={ssh:{target:'',port:'22',user:''},telnet:{target:'',port:'23'}};
  document.addEventListener('input',event=>{
   const kind=event.target.form?.dataset.winTerminal;
   if(terminalKinds.includes(kind)&&Object.hasOwn(values[kind],event.target.name))
    values[kind][event.target.name]=event.target.value;
  });
  return {...suite,
   handles:id=>terminalKinds.includes(id)||suite.handles(id),
   detail(id){
    if(!terminalKinds.includes(id))return suite.detail(id);
    const v=values[id];
    const user=id==='ssh'?'<label>'+E(T('pro.sshUser'))+'<input data-win-terminal-field="user" name="user" maxlength="64" autocomplete="off" value="'+E(v.user)+'"></label>':'';
    return '<section class="pro-detail"><h2>'+E(T('tool.'+id))+'</h2><p>'+E(T('win.terminal.'+id))+
     '</p><form data-win-terminal="'+id+'"><div class="pro-form"><label>'+E(T('win.diag.target'))+
     '<input data-win-terminal-field="target" name="target" required maxlength="253" autocomplete="off" value="'+E(v.target)+
     '"></label><label>'+E(T('common.port'))+'<input data-win-terminal-field="port" name="port" type="number" min="1" max="65535" required value="'+E(v.port)+
     '"></label>'+user+'</div><div class="pro-actions dock"><button class="primary" type="submit">'+E(T('win.terminal.open'))+'</button></div></form></section>';
   }
  };
 };
 document.addEventListener('submit',event=>{
  const kind=event.target.dataset.winTerminal;
  if(!terminalKinds.includes(kind))return;
  event.preventDefault();
  const fields=new FormData(event.target);
  Android.openTerminal(fields.get('target').trim(),Number(fields.get('port')),kind,(fields.get('user')||'').trim());
 });
 let panel, form, tool, target, port, dns, output, run, stop, save, job=null, result=null;
 function node(tag,text){const element=document.createElement(tag);if(text)element.textContent=text;return element;}
 function label(key,input){const element=node('label',T(key));element.append(input);return element;}
 function button(key,action){const element=node('button',T(key));element.type='button';element.className='secondary';element.onclick=action;return element;}
 function selectOf(entries){
  const select=node('select');
  for(const [value,text] of entries){const option=node('option',text);option.value=value;select.append(option);}
  return select;
 }
 function update(){
  target.parentElement.hidden=!['route','dns','tcp'].includes(tool.value);
  port.parentElement.hidden=tool.value!=='tcp';
  dns.parentElement.hidden=tool.value!=='dns';
  run.disabled=!!job;
  stop.disabled=!job;
  save.disabled=!result;
 }
 function build(){
  panel=node('details');panel.className='card';panel.id='windows-diagnostics';panel.append(node('summary',T('win.diag.title')));
  const note=node('p',T('win.diag.scope'));note.className='pro-caption';panel.append(note);
  form=node('form');form.className='pro-form';panel.append(form);
  tool=selectOf(options.map(([key,name])=>[key,T(name)]));tool.onchange=update;
  target=node('input');target.maxLength=253;target.setAttribute('autocomplete','off');
  port=node('input');port.type='number';port.min=1;port.max=65535;port.value=443;
  const records=['A','AAAA','CNAME','NS','MX','TXT','PTR','SOA','SRV'];
  dns=selectOf(records.map(value=>[value,value]));
  form.append(label('win.diag.title',tool),label('win.diag.target',target),label('win.diag.port',port),label('win.diag.record',dns));
  const actions=node('div');actions.className='pro-actions';
  run=node('button',T('win.diag.run'));run.type='submit';run.className='primary';
  stop=button('common.stop',()=>Android.stopProfessional());
  save=button('win.diag.export',()=>{if(result)Android.exportProject(JSON.stringify(result,null,2));});
  actions.append(run,stop,save);form.append(actions);
  output=node('pre');output.setAttribute('role','status');output.className='pro-output';
  output.style.whiteSpace='pre-wrap';output.style.overflowWrap='anywhere';panel.append(output);
  form.onsubmit=event=>{
   event.preventDefault();
   if(job)return;
   const kind=tool.value,config={kind};
   if(!target.parentElement.hidden){config.target=target.value.trim();if(!config.target){target.focus();return;}}
   if(kind==='tcp'){if(!port.checkValidity())return;config.port=Number(port.value);}
   if(kind==='dns')config.dnsType=dns.value;
   result=null;job={kind,id:null,rows:[]};output.textContent=T('common.starting');update();
   Android.runProfessional(JSON.stringify(config));
  };
  update();
 }
 window.WifiWindowsDiagnostics={
  mount(){
   const landing=document.querySelector('#content > .pro-landing');
   if(!landing)return;
   if(!panel)build();
   if(panel.parentElement!==landing)landing.append(panel);
  },
  event(event){
   if(!job||event.kind!==job.kind)return false;
   if(event.type==='start'){job.id=event.id;output.textContent=T('common.testing');}
   else if(event.id===job.id&&event.type==='row'){job.rows.push(event);output.textContent=JSON.stringify(job.rows,null,2);}
   else if(event.id===job.id&&event.type==='done'){
    result={schema:'wifi-clear-windows-diagnostic-1',kind:job.kind,rows:job.rows,status:event.reason,code:event.code};
    job=null;output.textContent=JSON.stringify(result,null,2);update();
   }
   return true;
  },
  failed(reason){
   if(!job||job.id)return false;
   job=null;output.textContent=reason||T('common.notAvailable');update();return true;
  }
 };
})();
