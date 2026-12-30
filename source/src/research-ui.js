const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,body,method=body===undefined?'GET':'POST'){
 const r=await fetch('/api/research/'+path,{method,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Research service unavailable.');return d;
}
export const websiteTable=websites=>`<table class="website-results"><thead><tr><th>Website</th><th>Credibility</th></tr></thead><tbody>${websites.map(w=>`<tr><td><a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.url)}</a></td><td><strong>${w.credibility}/10</strong></td></tr>`).join('')}</tbody></table>`;
export async function mountResearch(root,user,{owner=false}={}){
 const status=await api('status');
 if(owner)return mountHost(root,user);
 root.innerHTML=`<section class="panel research-intro"><p class="eyebrow">REDMONT PROJECT · WEBSITE RESEARCH</p><h2>Find your next source.</h2><p>Centralize websites for your next creation, campaign or research project.</p><p class="muted">Credibility scores are AI estimates based on the pages the local host can read. They are not a guarantee of accuracy.</p><p id="qwen-connection" role="status">${status.online?'Local Qwen computer connected':'Local Qwen computer offline'} · Up to ${status.max_websites} websites per prompt</p>${user?.archive_admin?'<a href="/research-host">Manage local host & website limit</a>':''}</section>${user?`<form id="website-prompt" class="panel"><label>Your prompt<textarea name="prompt" rows="4" minlength="3" maxlength="2000" required placeholder="Find reliable audience research and advertising resources for independent creators"></textarea></label><label class="check-label"><input type="checkbox" name="consent" required>Send this prompt to the project’s local research computer and web search services.</label><p class="muted small">Saved with your account for 30 days. Delete any request below. Avoid putting secrets in prompts.</p><p class="form-error" role="alert"></p><button class="primary">Find websites</button></form><section class="panel"><h2>Your research requests</h2><p id="website-status" role="status"></p><div id="website-jobs"></div></section><section class="panel"><div id="website-output"></div></section>`:'<section class="panel"><p>Log in to save prompts and research results.</p><a class="button primary" href="/login?next=%2Fresearch">Log in</a></section>'}`;
 if(!user)return;
 let selected=null,disposed=false,polling=false;
 const jobsHost=root.querySelector('#website-jobs'),output=root.querySelector('#website-output'),notice=root.querySelector('#website-status');
 const alive=()=>!disposed&&root.isConnected&&root.contains(jobsHost);
 const observer=new MutationObserver(()=>{if(!alive()){disposed=true;observer.disconnect();clearInterval(timer);}});
 observer.observe(document.body,{childList:true,subtree:true});
 const show=job=>{
  selected=job.id;
  notice.textContent=({queued:'Queued for the local computer.',processing:'Searching and scoring websites…',completed:job.websites.length?'Research complete.':'No websites could be verified for this prompt.',failed:job.error,cancelled:'Request cancelled.'})[job.status];
  output.innerHTML=job.status==='completed'&&job.websites.length?websiteTable(job.websites):'';
 };
 async function refresh(){
  if(!alive()||polling)return;polling=true;
  try{
   const [{jobs},connection]=await Promise.all([api('jobs'),api('status')]);if(!alive())return;
   root.querySelector('#qwen-connection').textContent=(connection.online?'Local Qwen computer connected':'Local Qwen computer offline')+' · Up to '+connection.max_websites+' websites per prompt';
   if(selected&&!jobs.some(j=>j.id===selected))selected=null;
   if(!selected&&jobs.length)selected=jobs[0].id;
   jobsHost.innerHTML=jobs.map(job=>`<div class="member-row"><button class="quiet" data-job="${job.id}" aria-pressed="${selected===job.id}">${esc(job.prompt)}</button><span>${esc(job.status)}</span><button class="small secondary" data-delete-job="${job.id}" aria-label="Delete research request">Delete</button></div>`).join('')||'<p class="muted">Your website research will appear here.</p>';
   const active=jobs.find(j=>j.id===selected);if(active)show(active);else{output.innerHTML='';notice.textContent='';}
   jobsHost.querySelectorAll('[data-job]').forEach(b=>b.onclick=()=>{show(jobs.find(j=>j.id===b.dataset.job));refresh();});
   jobsHost.querySelectorAll('[data-delete-job]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api('jobs/'+b.dataset.deleteJob,{},'DELETE');if(selected===b.dataset.deleteJob)selected=null;await refresh();}catch(e){notice.textContent=e.message;}});
  }catch(e){if(alive())notice.textContent=e.message;}finally{polling=false;}
 }
 const form=root.querySelector('#website-prompt');form.onsubmit=async event=>{
  event.preventDefault();const button=form.querySelector('button'),error=form.querySelector('.form-error');button.disabled=true;error.textContent='';
  try{const d=await api('jobs',{prompt:form.elements.prompt.value,consent:form.elements.consent.checked});selected=d.job.id;output.innerHTML='';show(d.job);await refresh();}catch(e){error.textContent=e.message;}finally{button.disabled=false;}
 };
 const timer=setInterval(refresh,5000);window.addEventListener('pagehide',()=>{disposed=true;clearInterval(timer);observer.disconnect();},{once:true});
 await refresh();
}
async function mountHost(root,user){
 if(!user?.archive_admin){root.innerHTML='<p>Project owner access is required.</p>';return;}
 const settings=await api('settings');
 root.innerHTML=`<section class="panel"><p class="eyebrow">OWNER CONTROLS</p><h2>Your local research computer</h2><p>${settings.online?'Connected':'Offline'} · ${settings.paired?'Paired':'Not paired'}</p><form id="host-settings"><label>Computer name<input name="label" maxlength="80" value="${esc(settings.label)}" required></label><label>Maximum websites per result<input type="number" name="max_websites" min="1" max="30" step="1" value="${settings.max_websites}" required></label><p class="form-error" role="alert"></p><button class="primary">Save settings</button><span role="status" id="host-saved"></span></form></section><section class="panel"><h2>Connect Qwen</h2><ol><li><a href="/redmont-qwen-host.zip" download>Download Redmont Qwen Host</a> and extract the ZIP on your Windows PC.</li><li>Open START-REDMONT-HOST.cmd. Use your installed Ollama Qwen model, such as qwen3:1.7b.</li><li>Create a connection token below, paste it into the program, then click Start host.</li></ol><p>The program pulls requests over HTTPS. Keep the computer awake and the host running. Ollama stays on localhost.</p><p><a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">Install Ollama</a> if needed. In a terminal, run <code>ollama pull qwen3:1.7b</code>.</p><div class="actions"><button id="pair-host">${settings.paired?'Replace connection token':'Create connection token'}</button><button id="revoke-host" class="secondary">Revoke connection</button></div><div id="pair-result" role="status"></div><p class="muted">Replacing or revoking the token disconnects the previous host. This token only permits research work; it grants no account, organization or admin access.</p><p><a href="/research">Open website research</a></p></section>`;
 root.querySelector('#host-settings').onsubmit=async e=>{
  e.preventDefault();const form=e.currentTarget,error=form.querySelector('.form-error'),button=form.querySelector('button');button.disabled=true;error.textContent='';
  try{await api('settings',{revision:settings.revision,label:form.elements.label.value,max_websites:Number(form.elements.max_websites.value)});settings.revision++;root.querySelector('#host-saved').textContent=' Settings saved.';}catch(e){error.textContent=e.message;}finally{button.disabled=false;}
 };
 const result=root.querySelector('#pair-result');
 for(const [selector,action]of [['#pair-host','pair'],['#revoke-host','revoke']])root.querySelector(selector).onclick=async e=>{
  if(settings.paired&&!confirm(action==='pair'?'Replace the connection token? The previous host will disconnect.':'Disconnect the research computer?'))return;
  const button=e.currentTarget;button.disabled=true;
  try{const r=await api(action,{});settings.revision++;settings.paired=Boolean(r.token);result.innerHTML=r.token?`<label>Copy this token into Redmont Qwen Host<input readonly autocomplete="off" spellcheck="false" value="${esc(r.token)}"></label><p>Shown only now. Keep it private.</p>`:'<p>Connection revoked.</p>';result.querySelector('input')?.select();}catch(e){result.textContent=e.message;}finally{button.disabled=false;}
 };
}
