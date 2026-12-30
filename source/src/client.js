import {mountResearch} from './research-ui.js';
import {mountEditor,safeHTML} from './editor.js';
import {enhance,workspace,advancedSearch,siteReaderTheme} from './workspace.js';
import {codeSequence,watchCodeShortcut} from './code-shortcut.js';
import {aiPrivacyPolicy} from './assistant-policy.js';
import {promptHistoryPage} from './assistant-ui.js';
import {publicDefaults} from './public-defaults.js';

const main=document.getElementById('main');
const CATEGORIES=['Government','Legislation','Business','Elections','People','Events','Organizations','Other Records'];
const descriptions=['Administrative history, offices, officials, and government actions.','Laws, bills, amendments, and the decisions that shape Redmont.','Companies, founders, and the history of Redmont’s economy.','Candidates, campaigns, election results, and public mandates.','The people and public figures behind the record.','Milestones, community events, and moments in history.','Published information from organizations across Redmont.','Documents and historical material from across the archive.'];
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug=value=>String(value).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const date=value=>value?(Number.isNaN(new Date(String(value)).getTime())?'Date unavailable':new Intl.DateTimeFormat('en-US',{dateStyle:'medium'}).format(new Date(String(value).includes('T')?value:String(value).replace(' ','T')+'Z'))):'—';
const url=new URL(location.href),path=url.pathname.replace(/\/$/,'')||'/';
let user=null,dirty=false;
let site=publicDefaults;
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function api(path,options={}){
 let response;try{response=await fetch(path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(30000),...options,headers:{'Content-Type':'application/json',...options.headers}});}catch(e){throw new Error(e.name==='TimeoutError'?'The server took too long. Your unsaved text is still in the editor.':'Could not reach the archive. Check your connection and retry.');}
 let data;try{data=await response.json();}catch{throw new Error('The server did not return a valid response. Check that the complete dist folder and its _worker.js were deployed.');}
 if(!response.ok){const error=new Error(data.error||'The request failed.');error.status=response.status;error.message+=' (Request '+(response.headers.get('X-Request-ID')||'unavailable')+')';throw error;}return data;
}
const send=(path,body,method='POST')=>api(path,{method,body:JSON.stringify(body)});
function title(value){document.title=value===site.siteName?value:value+' | '+site.siteName;}
function presentSite(settings){
 site={...publicDefaults,...settings};
 if(site.siteName!==publicDefaults.siteName){
  for(const name of document.querySelectorAll('[data-archive-name]'))name.textContent=site.siteName;
 }
 document.getElementById('archive-motto').textContent=site.footerMotto;
 document.querySelector('nav a[href="/library"]').hidden=!site.showLibrary;
 Object.assign(document.body.dataset,{accent:site.accent,readingWidth:site.readingWidth,readingScale:site.readingScale});
 siteReaderTheme(site.defaultAppearance);
 const notices=document.getElementById('service-announcements');
 const messages=[site.maintenance?'Public submissions and archive edits are paused for maintenance.':'',site.announcement].filter(Boolean);
 for(const message of messages){
  const p=document.createElement('p');p.className='notice';p.textContent=message;notices.append(p);
 }
 notices.hidden=messages.length===0;
}
function page(content){main.innerHTML=`<div class="container section">${content}</div>`;}
function errorMessage(error){return `<div class="notice form-error" role="alert">${esc(error.message)}</div>`;}
function toast(message){const el=document.getElementById('toast');el.textContent=message;el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,4500);}
function requireLogin(){if(!user){page(`<div class="auth-card"><h1>Log in to continue</h1><p class="muted">Your account gives you access to your organizations and editing tools.</p><a class="button primary" href="/login?next=${encodeURIComponent(location.pathname+location.search)}">Log in</a></div>`);return false;}return true;}
function badge(status){return `<span class="badge ${esc(status)}">${status==='deleted'?'Trash':esc(status)}</span>`;}
function row(doc,manage=false){return `<article class="record-row"><div>${manage?badge(doc.status):`<span class="eyebrow">${esc(doc.category||doc.organization_name||'Organization page')}</span>`}<h3><a href="${esc(doc.url)}">${esc(doc.title)}</a></h3><p>${esc(doc.excerpt||'')}</p></div>${manage?`<a class="button small" href="/edit?kind=${doc.kind}&id=${doc.id}">Edit</a>`:`<a class="arrow" href="${esc(doc.url)}" aria-label="Read ${esc(doc.title)}">↗</a>`}</article>`;}
function sourceList(sources){return sources?.length?`<ol class="sources">${sources.map((s,i)=>`<li value="${s.number||i+1}"><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>${s.excerpt?`<p>${esc(s.excerpt)}</p>`:''}</li>`).join('')}</ol>`:'';}
function showRecovery(container,code,message='Save your recovery code'){
 container.innerHTML=`<div class="notice"><h2>${esc(message)}</h2><p>This code can reset your password. Keep it somewhere private. It is shown only here; generating another replaces it.</p><div class="code-box" data-code>${esc(code)}</div><div class="actions"><button type="button" data-copy>Copy code</button><button type="button" data-download>Download code</button><a href="/account" class="button primary">Go to account</a></div></div>`;
 container.querySelector('[data-copy]').onclick=()=>copy(code,'Recovery code copied.');
 container.querySelector('[data-download]').onclick=()=>download('Redmont-Recovery-Code.txt',`Redmont Project\nUsername: ${user?.username||''}\nRecovery code: ${code}\nKeep private. Each password reset replaces this code.\n`,'text/plain');
}
function download(name,text,type='application/json'){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([text],{type}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
async function copy(value,message='Link copied.'){try{await navigator.clipboard.writeText(value);toast(message);}catch{toast('Select and copy the value manually.');}}
function wireSearch(form,organization=null){
 form.onsubmit=event=>{event.preventDefault();const q=new FormData(form).get('q').trim();if(!q)return;
  if(q.toLowerCase().startsWith('?create ')&&user?.archive_admin){const parts=q.slice(8).trim().split(/\s+/),category=parts.pop();location.href='/edit?kind=record&title='+encodeURIComponent(parts.join(' '))+'&category='+encodeURIComponent(category);return;}
  location.href='/search?q='+encodeURIComponent(q)+(organization?'&organization='+encodeURIComponent(organization):'');
 };
}
function searchForm(placeholder='Search names, records, or a question…',query=''){return `<form class="search-bar" role="search"><input name="q" type="search" aria-label="Search the archive" placeholder="${esc(placeholder)}" value="${esc(query)}" maxlength="200" required><button class="primary">Search archive</button></form>`;}
async function home(){
 title(site.siteName);
 const [heading, ...subheading] = site.heroHeading.split('\n');
 const collections=site.showCollections?`
  <div class="section-heading"><div><div class="eyebrow">The archive index</div><h2>Explore the collections</h2></div>
   <p>Eight collections. One public record.</p></div>
  <div class="grid">${CATEGORIES.map((c,i)=>`<a class="card" href="/archive/${slug(c)}">
   <span class="card-icon">${['§','¶','◇','✓','♙','◷','▤','≡'][i]}</span><span class="eyebrow">Collection ${String(i+1).padStart(2,'0')}</span>
   <h3>${esc(c)}</h3><p>${descriptions[i]}</p><span class="card-link">View collection →</span></a>`).join('')}</div>`:'';
 main.innerHTML=`<section class="hero"><div class="container hero-layout"><div>
  ${site.heroEyebrow?`<div class="eyebrow">${esc(site.heroEyebrow)}</div>`:''}
  <h1>${esc(heading)}${subheading.length?`<br><em>${subheading.map(esc).join('<br>')}</em>`:''}</h1>
  ${site.heroIntro?`<p>${esc(site.heroIntro)}</p>`:''}
  <p><a class="button primary" href="/research">Find credible websites →</a></p>${searchForm()}<div class="quick-links"><a href="/archive/all">Browse records</a><a href="/organizations">Explore organizations</a>
  ${user?.archive_admin?'<a href="/edit?kind=record">Create record</a>':''}</div></div>
  <div class="hero-plate" aria-hidden="true"><span class="seal">RP</span><span class="plate-label">${esc(site.siteName.toUpperCase())}</span></div>
 </div></section><div class="container section">
  ${site.featuredRecord?'<section id="featured-record" class="featured-record" hidden></section>':''}
  ${collections}
  ${site.homeRecentCount?`<div class="section-heading top-gap"><div><div class="eyebrow">Recently added</div><h2>From the archive</h2></div>
   <a class="button small secondary" href="/archive/all">View all records →</a></div>
   <div id="recent" class="document-list"><p class="muted">Loading records…</p></div>`:''}
  <section id="about" class="split-section"><div><div class="eyebrow">INFORMATION FOR CREATORS & ADVERTISERS</div><h2>Bring your sources<br>into one project.</h2></div>
   <div><p>Redmont Project brings websites, research, documents and organization data together. Local Qwen AI finds websites and estimates credibility on a scale of 1–10.</p>
   <p>Organizations keep their pages, teams and revision history. Choose private access to hide an organization from the directory and protect entry with a password.</p>
   ${site.organizationsOpen&&!site.maintenance?'<a class="button small secondary" href="/create-organization">Add your organization →</a>':''}</div></section>
 </div>`;
 wireSearch(main.querySelector('form'));
 const featured=document.getElementById('featured-record');
 const recent=document.getElementById('recent');
 await Promise.all([
  featured&&api('/api/documents/record/'+site.featuredRecord).then(({document:record})=>{
   if(record.status!=='published')return;
   featured.innerHTML='<h2>Featured record</h2>'+row(record);featured.hidden=false;
  }).catch(()=>{}),
  recent&&api('/api/documents?kind=record&limit='+site.homeRecentCount).then(({documents})=>{
   recent.innerHTML=documents.length?documents.map(x=>row(x)).join(''):'<div class="empty">There are no published records yet.</div>';
  }).catch(error=>{recent.innerHTML=errorMessage(error);})
 ]);
 if(location.hash==='#about')document.getElementById('about').scrollIntoView();
}
async function auth(kind){
 const reset=kind==='reset',register=kind==='register',heading=reset?'Reset your password':register?'Create your account':'Welcome back';title(heading);
 if(register&&(!site.registrationsOpen||site.maintenance)){
  page('<div class="auth-card"><h1>Registrations are paused</h1><p>Existing accounts can still sign in.</p><a class="button primary" href="/login">Log in</a></div>');
  return;
 }
 page(`<div class="auth-card"><div class="eyebrow">Redmont Project</div><h1>${heading}</h1><p class="muted">${reset?'Enter the recovery code you saved when creating your account or in account settings.':register?'Create an organization and help preserve the record.':'Log in to manage your organizations and records.'}</p><form id="auth-form"><label>Username<input name="username" autocomplete="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9_-]+"></label>${reset?'<label>Recovery code<input name="recovery_code" autocomplete="off" required spellcheck="false"></label>':''}<label>${reset?'New password':'Password'}<input name="password" type="password" autocomplete="${register||reset?'new-password':'current-password'}" minlength="8" maxlength="256" required></label>${register||reset?'<label>Confirm password<input name="confirm" type="password" autocomplete="new-password" minlength="8" required></label>':''}<label class="check-label"><input type="checkbox" id="show-password"> Show password</label><p class="form-error" role="alert" id="auth-error"></p><button class="primary submit">${reset?'Reset password':register?'Create account':'Log in'}</button></form><div id="recovery-result"></div><p class="auth-bottom">${register?'<a href="/login">Already registered? Log in →</a>':reset?'<a href="/login">Back to log in →</a>':'<a href="/register">Create account</a> · <a href="/reset-password">Forgot password?</a>'}</p>${reset?'<p class="muted"><small>Existing account without a code? While logged in, generate one in Account → Password recovery. Accounts do not have verified email addresses, so an email address cannot be used to reset them.</small></p>':''}</div>`);
 if(register&&site.signupReview){
  document.getElementById('auth-form').insertAdjacentHTML('beforebegin','<p class="notice">New accounts require archive approval before sign-in.</p>');
 }
 document.getElementById('show-password').onchange=e=>main.querySelectorAll('input[name=password],input[name=confirm]').forEach(x=>x.type=e.target.checked?'text':'password');
 document.getElementById('auth-form').onsubmit=async event=>{
  event.preventDefault();const form=event.currentTarget,data=Object.fromEntries(new FormData(form)),button=form.querySelector('button'),error=document.getElementById('auth-error');error.textContent='';
  if((register||reset)&&data.password!==data.confirm){error.textContent='Passwords do not match.';return;}
  button.disabled=true;
  try{
   const result=await send('/api/'+(reset?'reset-password':kind),data);
   if(register||reset){
    if(register)user=result.user;
    form.hidden=true;
    const heading=reset?'Password reset. Save your new code.':result.pending?'Signup submitted for approval':'Account created. Save your recovery code.';
    const host=document.getElementById('recovery-result');
    showRecovery(host,result.recovery_code,heading);
    if(result.pending){
     const notice=document.createElement('p');notice.textContent='You can sign in once the archive owner approves your signup.';
     host.querySelector('h2').after(notice);
    }
    if(reset||result.pending){host.querySelector('a').href='/login';host.querySelector('a').textContent='Log in';}
   }
   else{const next=url.searchParams.get('next');location.href=next&&next.startsWith('/')&&!next.startsWith('//')&&!next.includes('\\')?next:'/account';}
  }catch(e){error.textContent=e.message;}finally{button.disabled=false;}
 };
}
async function listOrganizations(){
 title('Organizations');page(`<div class="section-heading"><div><div class="eyebrow">The organization directory</div><h1>Organizations</h1><p class="muted">Explore information published by Redmont’s organizations.</p></div><a class="button primary" href="/create-organization">Create organization</a></div><label>Filter organizations<input id="org-filter" type="search" placeholder="Search name or description…"></label><div id="org-grid" class="grid"></div>`);
 const data=await api('/api/organizations');const render=q=>{const orgs=data.organizations.filter(x=>(x.name+' '+x.description).toLowerCase().includes(q.toLowerCase()));document.getElementById('org-grid').innerHTML=orgs.length?orgs.map(org=>`<a class="card" href="/organizations/${esc(org.slug)}"><span class="eyebrow">Organization</span><h3>${esc(org.name)}</h3><p>${esc(org.description||'No description has been published.')}</p><span class="card-link">Explore organization →</span></a>`).join(''):'<div class="empty">No matching organizations.</div>';};render('');document.getElementById('org-filter').oninput=e=>render(e.target.value);
}
async function createOrganization(){
 if(!requireLogin())return;title('Create organization');
 if(!site.organizationsOpen||site.maintenance){page('<h1>New organizations are paused</h1><a href="/organizations">Browse organizations</a>');return;}
 page(`<div class="auth-card"><div class="eyebrow">A home for your records</div><h1>Create organization</h1><form id="create-org"><label>Name<input name="name" maxlength="100" required></label><label>Organization URL<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" minlength="2" maxlength="100" required placeholder="example-organization"></label><label>Description<textarea name="description" rows="4" maxlength="2000"></textarea></label><label class="check-label"><input type="checkbox" name="is_private"> Private organization — hide from the directory</label><label>Organization entry password<input type="password" name="password" minlength="8" maxlength="256" autocomplete="new-password"></label><p class="muted"><small>A private organization requires a password. Your owner account and the project administrator retain access.</small></p><p class="muted"><small>You become the owner and can invite editors from organization settings.</small></p><p class="form-error" role="alert"></p><button class="primary submit">Create organization</button></form></div>`);
 const form=document.getElementById('create-org');let touched=false;form.elements.slug.oninput=()=>touched=true;form.elements.name.oninput=()=>{if(!touched)form.elements.slug.value=slug(form.elements.name.value);};
 form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button');button.disabled=true;try{const result=await send('/api/organizations',{...Object.fromEntries(new FormData(form)),is_private:form.elements.is_private.checked});location.href='/organizations/'+result.organization.slug;}catch(e){form.querySelector('.form-error').textContent=e.message;button.disabled=false;}};
}
async function archive(category){
 const c=category==='all'?null:CATEGORIES.find(c=>slug(c)===category);if(!c&&category!=='all')throw new Error('Collection not found.');
 title(c||'All records');page(`<div class="breadcrumbs"><a href="/">Home</a> / Archive</div><div class="section-heading"><div><div class="eyebrow">Public archive</div><h1>${esc(c||'All records')}</h1><p class="muted">Published records from the Redmont Project.</p></div>${user?.archive_admin?`<a class="button primary" href="/edit?kind=record${c?'&category='+encodeURIComponent(c):''}">Create record</a>`:''}</div>${searchForm('Search the public archive…')}<div id="records" class="document-list top-gap"></div><div id="pagination"></div>`);
 wireSearch(main.querySelector('form'));let offset=0;const load=async()=>{const data=await api('/api/documents?kind=record&limit=30&offset='+offset+(c?'&category='+encodeURIComponent(c):''));document.getElementById('records').innerHTML=data.documents.length?data.documents.map(d=>row(d)).join(''):'<div class="empty">No published records in this collection yet.</div>';paginate(document.getElementById('pagination'),data,async n=>{offset=n;await load();main.scrollIntoView();});};await load();
}
function paginate(host,data,change){host.innerHTML=`<div class="pagination"><span class="result-count">${data.total?data.offset+1:0}–${Math.min(data.offset+data.limit,data.total)} of ${data.total}</span><div class="actions inline"><button class="small secondary" data-prev ${data.offset===0?'disabled':''}>Previous</button><button class="small secondary" data-next ${data.offset+data.limit>=data.total?'disabled':''}>Next</button></div></div>`;host.querySelector('[data-prev]').onclick=()=>change(Math.max(0,data.offset-data.limit));host.querySelector('[data-next]').onclick=()=>change(data.offset+data.limit);}
async function organizationPage(key){
 const data=await api('/api/organizations/'+encodeURIComponent(key)),org=data.organization,edit=data.can_edit;title(org.name);
 page(`<div class="breadcrumbs"><a href="/organizations">Organizations</a> / ${esc(org.name)}</div><div class="section-heading"><div class="page-intro"><div class="eyebrow">Organization archive${org.deleted?' · Archived':''}</div><h1>${esc(org.name)}</h1><p>${esc(org.description||'No description has been published.')}</p></div>${edit?`<a class="button primary" href="/edit?kind=page&organization=${org.id}">Create page</a>`:''}</div>${org.deleted?'<div class="notice">This organization is archived and hidden from public browsing.</div>':searchForm('Search this organization’s published pages…')}${edit?'<div class="tabs" id="org-tabs"><button data-filter="published" aria-pressed="true">Published</button><button data-filter="draft">Drafts</button><button data-filter="deleted">Trash</button><button data-filter="">All</button></div>':''}<p class="top-gap"><a class="button secondary" href="/hub#organization/${org.id}">Community profile, membership & events</a></p><div id="org-documents" class="document-list top-gap"></div><div id="org-pagination"></div>${org.role==='owner'?'<div id="org-settings"></div>':''}`);
 if(!org.deleted){wireSearch(main.querySelector('form'),org.slug);let filter='published',offset=0;const load=async()=>{const data=await api(`/api/organizations/id/${org.id}/pages?limit=30&offset=${offset}${edit?'&manage=1'+(filter?'&status='+filter:''):''}`);document.getElementById('org-documents').innerHTML=data.pages.length?data.pages.map(d=>row({...d,url:`/organizations/${org.slug}/${d.slug}`},edit)).join(''):'<div class="empty">There are no pages in this view.</div>';paginate(document.getElementById('org-pagination'),data,n=>{offset=n;return load();});};await load();main.querySelectorAll('[data-filter]').forEach(btn=>btn.onclick=()=>{filter=btn.dataset.filter;offset=0;main.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));load().catch(e=>toast(e.message));});}
 if(org.role==='owner')await organizationSettings(document.getElementById('org-settings'),org);
}
async function organizationSettings(host,org){
 host.innerHTML=`<details><summary>Organization settings · Owner</summary><form id="org-details"><div class="field-row"><label>Name<input name="name" value="${esc(org.name)}" maxlength="100" required></label><label>URL<input value="${esc(org.slug)}" readonly></label></div><label>Description<textarea name="description" maxlength="2000" rows="3">${esc(org.description||'')}</textarea></label><button class="small">Save details</button><span class="form-error" role="alert"></span></form><h3 class="top-gap">Organization privacy</h3><form id="org-privacy"><label class="check-label"><input type="checkbox" name="is_private"> Private — hide from public directory and search</label><label>Entry password<input name="password" type="password" minlength="8" maxlength="256" autocomplete="new-password" placeholder="Leave blank to keep current password"></label><p class="muted">Visitors and members must enter the password. The owner and project administrator retain access. Changing these settings invalidates previous entry grants.</p><button class="small">Save privacy</button><p class="form-error" role="alert"></p></form><h3 class="top-gap">Team permissions</h3><p class="muted"><small>Owners manage settings and team access. Editors create, publish, edit and restore pages. Viewers can read public pages; drafts stay private.</small></p><form id="member-form"><div class="field-row"><label>Existing username<input name="username" required maxlength="30"></label><label>Role<select name="role"><option value="editor">Editor</option><option value="viewer">Viewer</option></select></label></div><button class="small">Add or update member</button><span class="form-error" role="alert"></span></form><div id="members"></div><h3 class="top-gap">Audit history</h3><div id="org-audit"></div><div class="actions"><button class="danger small" id="archive-org">${org.deleted?'Restore organization':'Archive organization'}</button></div></details>`;
 host.querySelector('#org-details').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;try{await send('/api/organizations/id/'+org.id,Object.fromEntries(new FormData(form)),'PUT');toast('Organization details saved.');}catch(e){form.querySelector('.form-error').textContent=e.message;}};
 const privacy=await api('/api/organizations/id/'+org.id+'/privacy'),privacyForm=host.querySelector('#org-privacy');privacyForm.elements.is_private.checked=privacy.is_private;privacyForm.onsubmit=async e=>{e.preventDefault();const b=privacyForm.querySelector('button');b.disabled=true;try{await send('/api/organizations/id/'+org.id+'/privacy',{revision:privacy.revision,is_private:privacyForm.elements.is_private.checked,password:privacyForm.elements.password.value},'PUT');location.reload();}catch(e){privacyForm.querySelector('.form-error').textContent=e.message;b.disabled=false;}};
 const loadMembers=async()=>{const data=await api(`/api/organizations/id/${org.id}/members`);host.querySelector('#members').innerHTML=data.members.length?data.members.map(m=>`<div class="member-row"><span>${esc(m.username)} <span class="badge">${esc(m.role)}</span></span><button class="small secondary" data-remove="${esc(m.username)}">Remove</button></div>`).join(''):'<p class="muted">Only the owner currently has team access.</p>';host.querySelectorAll('[data-remove]').forEach(btn=>btn.onclick=async()=>{try{await send(`/api/organizations/id/${org.id}/members`,{username:btn.dataset.remove},'DELETE');await loadMembers();toast('Member removed.');}catch(e){toast(e.message);}});};await loadMembers();
 host.querySelector('#member-form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;try{await send(`/api/organizations/id/${org.id}/members`,Object.fromEntries(new FormData(form)));form.reset();await loadMembers();toast('Team permissions updated.');}catch(e){form.querySelector('.form-error').textContent=e.message;}};
 await auditList(host.querySelector('#org-audit'),`/api/organizations/id/${org.id}/audit`);
 host.querySelector('#archive-org').onclick=async()=>{if(!confirm(org.deleted?'Restore this organization and its published pages?':'Archive this organization? Its pages will disappear from public browsing. You can restore it from your account.'))return;try{await send('/api/organizations/id/'+org.id,{deleted:!org.deleted},'PUT');location.reload();}catch(e){toast(e.message);}};
}
async function auditList(host,path){const data=await api(path);host.innerHTML=data.events.length?data.events.map(e=>`<div class="audit-row">${esc(e.action.replace(/_/g,' '))} · ${esc(e.username||'Former account')}<small>${date(e.created_at)}${e.document_id?' · Record '+e.document_id:''}</small></div>`).join(''):'<p class="muted">No changes have been recorded yet.</p>';}
async function displayDocument(data){
 const doc=data.document,org=data.organization;window.redmontDocument=doc;title(doc.title);
 page(`<div class="breadcrumbs"><a href="${org?'/organizations/'+esc(org.slug):'/archive/all'}">${org?esc(org.name):'Archive'}</a> / ${esc(doc.title)}</div><div class="document-heading"><div><span class="eyebrow">${esc(doc.category||org?.name||'Organization page')}</span><h1>${esc(doc.title)}</h1>${doc.on_hold?'<span class="badge">Page on hold</span>':doc.status!=='published'?badge(doc.status):''}<p class="document-meta">Updated ${date(doc.updated_at)}${doc.can_edit?' · Revision '+doc.version:''}</p></div><div class="actions inline"><button class="small secondary" id="print-record">Print / PDF</button><button class="small secondary" id="copy-link">Copy link</button><a class="button small secondary" href="/hub#record/${doc.kind}/${doc.id}">Research details</a>${doc.can_edit?`<a class="button small primary" href="/edit?kind=${doc.kind}&id=${doc.id}">Edit record</a>`:''}</div></div><article class="paper richtext" id="record-content"></article>${doc.sources.length?'<section><h2 class="top-gap">Sources</h2>'+sourceList(doc.sources)+'</section>':''}`);
 const content=document.getElementById('record-content');content.innerHTML=safeHTML(doc.content);content.querySelectorAll('input').forEach(x=>x.disabled=true);document.getElementById('print-record').onclick=()=>window.print();document.getElementById('copy-link').onclick=()=>copy(location.href);
}
async function account(){
 if(!requireLogin())return;title('Your account');
 if(user.restricted){location.replace('/moderation');return;}
 const data=await api('/api/organizations?mine=1');
 page(`<div class="section-heading"><div><div class="eyebrow">Your workspace</div><h1>${esc(user.username)}</h1><p class="muted">Your organizations, records, and account settings.</p></div><div class="actions inline"><a href="/create-organization" class="button primary">Create organization</a><button id="log-out" class="secondary">Log out</button></div></div><div class="account-grid"><div><section class="panel"><h2>Your organizations</h2><div class="document-list">${data.organizations.length?data.organizations.map(o=>`<div class="member-row"><div><a href="/organizations/${esc(o.slug)}">${esc(o.name)}</a> ${badge(o.deleted?'deleted':o.role||'viewer')}</div><a class="button small secondary" href="/organizations/${esc(o.slug)}">Open →</a></div>`).join(''):'<p class="muted">You have not joined or created an organization yet.</p>'}</div></section>${user.archive_admin?'<section class="panel"><div class="section-heading"><h2>Main archive</h2><p><a href="/research-host">Local Qwen host & website limit →</a></p><a class="button small primary" href="/edit?kind=record">Create record</a></div><div class="tabs" id="admin-tabs"><button data-state="" aria-pressed="true">All</button><button data-state="draft">Drafts</button><button data-state="published">Published</button><button data-state="deleted">Trash</button></div><div id="admin-records" class="document-list"></div><div id="admin-pagination"></div><details><summary>Main archive audit history</summary><div id="archive-audit"></div></details></section>':''}<section class="panel"><h2>Export your records</h2><p class="muted">Download your owned organizations, records, and revision history as JSON.</p><button class="small" id="export-data">Download export</button></section></div><div><section class="panel"><h2>Password recovery</h2><p class="muted">${user.has_recovery_code?'A recovery code is set. Generating another replaces your previous code.':'Set up your recovery code so you can reset a forgotten password.'}</p><form id="recovery-form"><label>Current password<input name="password" type="password" autocomplete="current-password" required></label><p class="form-error" role="alert"></p><button class="small">Generate recovery code</button></form><div id="new-code"></div></section><section class="panel"><h2>Change password</h2><form id="change-password"><label>Current password<input name="current_password" type="password" autocomplete="current-password" required></label><label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="256" required></label><label>Confirm new password<input name="confirm" type="password" autocomplete="new-password" minlength="8" required></label><p class="form-error" role="alert"></p><button class="small">Update password</button></form></section></div></div>`);
 document.getElementById('log-out').onclick=async()=>{try{await send('/api/logout',{});sessionStorage.clear();location.href='/';}catch(e){toast(e.message);}};
 document.getElementById('export-data').onclick=async()=>{try{download('Redmont-Archives-Export.json',JSON.stringify(await api('/api/account/export'),null,2));}catch(e){toast(e.message);}};
 document.getElementById('recovery-form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget;try{const result=await send('/api/recovery-code',Object.fromEntries(new FormData(form)));form.reset();showRecovery(document.getElementById('new-code'),result.recovery_code);}catch(e){form.querySelector('.form-error').textContent=e.message;}};
 document.getElementById('change-password').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,data=Object.fromEntries(new FormData(form));if(data.password!==data.confirm){form.querySelector('.form-error').textContent='Passwords do not match.';return;}try{await send('/api/change-password',data);form.reset();toast('Password changed. Other sessions have been signed out.');}catch(e){form.querySelector('.form-error').textContent=e.message;}};
 if(user.archive_admin){let state='',offset=0;const load=async()=>{const result=await api('/api/documents?kind=record&manage=1&limit=15&offset='+offset+(state?'&status='+state:''));document.getElementById('admin-records').innerHTML=result.documents.length?result.documents.map(d=>row(d,true)).join(''):'<div class="empty">No records in this view.</div>';paginate(document.getElementById('admin-pagination'),result,n=>{offset=n;return load();});};await load();document.querySelectorAll('[data-state]').forEach(btn=>btn.onclick=()=>{state=btn.dataset.state;offset=0;document.querySelectorAll('[data-state]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));load().catch(e=>toast(e.message));});await auditList(document.getElementById('archive-audit'),'/api/audit');}
}
async function editDocument(){
 if(!requireLogin())return;
 const kind=path==='/create-page'?'page':url.searchParams.get('kind')||'record',id=url.searchParams.get('id');
 if(!['record','page'].includes(kind))throw new Error('Unknown document type.');
 if(kind==='record'&&!user.archive_admin)throw new Error('Only kaelzvx can create or edit main archive records.');
 let doc=id?(await api(`/api/documents/${kind}/${id}`)).document:null;
 if(doc&&!doc.can_edit)throw new Error('You do not have permission to edit this page.');
 let organizations=[];
 if(kind==='page'){organizations=(await api('/api/organizations?mine=1')).organizations.filter(o=>!o.deleted&&['owner','editor'].includes(o.role));if(!organizations.length){page('<div class="auth-card"><h1>Create an organization first</h1><p class="muted">Organization pages need an owner or editor account.</p><a class="button primary" href="/create-organization">Create organization</a></div>');return;}}
 title(doc?'Edit '+doc.title:kind==='page'?'Create organization page':'Create archive record');
 const category=CATEGORIES.find(c=>c.toLowerCase()===(url.searchParams.get('category')||'').toLowerCase())||'Government';
 page(`<div class="editor-shell"><div class="breadcrumbs"><a href="/account">Your account</a> / ${doc?'Edit record':'Create record'}</div><div class="section-heading"><div><div class="eyebrow">${kind==='page'?'Organization page':'Main archive record'}</div><h1>${doc?'Edit the record':'Add to the record'}</h1></div><span id="document-status">${badge(doc?.status||'draft')}</span></div><div id="draft-recovery"></div><form id="edit-form"><label>Title<input name="title" value="${esc(doc?.title||url.searchParams.get('title')||'')}" maxlength="200" required placeholder="Give this record a clear title"></label><div class="field-row">${kind==='page'?`<label>Organization<select name="organization_id" ${doc?'disabled':''}>${organizations.map(o=>`<option value="${o.id}" ${+o.id===+(doc?.organization_id||url.searchParams.get('organization'))?'selected':''}>${esc(o.name)}</option>`).join('')}</select></label><label>Page URL<input name="slug" value="${esc(doc?.slug||'')}" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="100" required placeholder="about-us"></label>`:`<label>Collection<select name="category">${CATEGORIES.map(c=>`<option ${c===(doc?.category||category)?'selected':''}>${esc(c)}</option>`).join('')}</select></label><div></div>`}</div><div class="editor-tools-bar"><span class="muted">Document content</span><div class="tabs actions inline"><button type="button" class="small" id="edit-tab" aria-pressed="true">Write</button><button type="button" class="small secondary" id="preview-tab" aria-pressed="false">Preview</button></div></div><div id="editor-host"></div><article id="editor-preview" class="paper richtext" hidden></article><details><summary>Record sources</summary><label>Sources, one per line<textarea name="sources" rows="4" placeholder="Source title | https://example.com/document">${esc((doc?.sources||[]).map(s=>s.title+' | '+s.url).join('\n'))}</textarea></label><p class="muted"><small>Use a title, a vertical bar, and an HTTP or HTTPS URL. Up to 20 sources.</small></p></details><p class="form-error" id="editor-error" role="alert"></p><div class="save-bar"><span class="save-state" id="save-state">${doc?'Revision '+doc.version+' · Saved to the archive':'Not saved to the archive'}</span><button type="button" id="save-draft">Save draft</button><button class="primary" id="publish">${doc?.status==='published'?'Save published record':'Publish record'}</button><a class="button secondary" id="view-record" href="${esc(doc?.url||'#')}" ${!doc?'hidden':''}>View record</a>${doc?'<button type="button" class="danger secondary" id="trash-record">Move to trash</button>':''}</div></form><details id="history-section" ${!doc?'hidden':''}><summary>Revision history</summary><div id="revisions"></div></details></div>`);
 const form=document.getElementById('edit-form'),error=document.getElementById('editor-error'),saveState=document.getElementById('save-state');
 let draftKey=`redmont-draft:${user.id}:${kind}:${doc?.id||'new-'+(url.searchParams.get('organization')||'')}`,timer=null,slugTouched=Boolean(doc);
 const editor=mountEditor(document.getElementById('editor-host'),doc?.content||'<p><br></p>',changed);
 function values(){return {...Object.fromEntries(new FormData(form)),organization_id:doc?.organization_id||form.elements.organization_id?.value,content:editor.getHTML(),version:doc?.version};}
 function storeDraft(){try{sessionStorage.setItem(draftKey,JSON.stringify({...values(),saved_at:Date.now()}));saveState.textContent='Unsaved changes · Draft kept in this tab';}catch{saveState.textContent='Unsaved changes · Save to keep your work';}}
 function changed(){dirty=true;clearTimeout(timer);timer=setTimeout(storeDraft,600);}
 form.addEventListener('input',changed);
 if(kind==='page'){form.elements.slug.oninput=()=>slugTouched=true;form.elements.title.oninput=()=>{if(!slugTouched)form.elements.slug.value=slug(form.elements.title.value);};}
 try{const recovery=JSON.parse(sessionStorage.getItem(draftKey));if(recovery){const host=document.getElementById('draft-recovery');host.innerHTML='<div class="notice">There is an unsaved draft in this tab. <button class="small" type="button" id="restore-local">Recover draft</button> <button class="small secondary" type="button" id="discard-local">Discard draft</button></div>';host.querySelector('#restore-local').onclick=()=>{for(const name of ['title','slug','category','sources','organization_id'])if(form.elements[name]&&recovery[name]!=null)form.elements[name].value=recovery[name];editor.setHTML(recovery.content);if(doc&&recovery.version)doc.version=recovery.version;dirty=true;saveState.textContent='Recovered draft · Save to the archive';host.innerHTML='';};host.querySelector('#discard-local').onclick=()=>{sessionStorage.removeItem(draftKey);host.innerHTML='';};}}catch{}
 function preview(on){document.getElementById('editor-host').hidden=on;const p=document.getElementById('editor-preview');p.hidden=!on;if(on){p.innerHTML=safeHTML(editor.getHTML());p.querySelectorAll('input').forEach(x=>x.disabled=true);}document.getElementById('edit-tab').setAttribute('aria-pressed',String(!on));document.getElementById('preview-tab').setAttribute('aria-pressed',String(on));}
 document.getElementById('preview-tab').onclick=()=>preview(true);document.getElementById('edit-tab').onclick=()=>preview(false);
 async function save(status){
  if(!form.reportValidity())return;error.textContent='';
  const inputs=values(),lines=(inputs.sources||'').split('\n').map(x=>x.trim()).filter(Boolean),sources=[];
  for(const line of lines){const split=line.indexOf('|');if(split<0){error.textContent='Each source needs a title | URL.';return;}const source={title:line.slice(0,split).trim(),url:line.slice(split+1).trim()};try{if(!['http:','https:'].includes(new URL(source.url).protocol))throw 0;}catch{error.textContent='Use an HTTP or HTTPS URL for every source.';return;}sources.push(source);}
  if(sources.length>20){error.textContent='Use no more than 20 sources.';return;}
  clearTimeout(timer);const buttons=form.querySelectorAll('.save-bar button');buttons.forEach(b=>b.disabled=true);saveState.textContent='Saving…';
  // Keep a snapshot now; an unsuccessful request must leave recoverable text intact.
  storeDraft();
  const fields=[...form.querySelectorAll('input,select,textarea')].map(el=>[el,el.disabled]);fields.forEach(([el])=>el.disabled=true);document.getElementById('editor-host').inert=true;
  try{
   const result=await send(doc?`/api/documents/${kind}/${doc.id}`:'/api/documents',{...inputs,kind,status,sources},doc?'PUT':'POST');
   sessionStorage.removeItem(draftKey);doc=result.document;dirty=false;draftKey=`redmont-draft:${user.id}:${kind}:${doc.id}`;sessionStorage.removeItem(draftKey);history.replaceState(null,'',`/edit?kind=${kind}&id=${doc.id}`);
   saveState.textContent=`Revision ${doc.version} · Saved ${status==='published'?'and published':status==='deleted'?'to trash':'as a draft'}`;
   document.getElementById('document-status').innerHTML=badge(doc.status);document.getElementById('view-record').hidden=false;document.getElementById('view-record').href=doc.url;document.getElementById('history-section').hidden=false;document.getElementById('publish').textContent=status==='published'?'Save published record':'Publish record';
   toast(status==='published'?'Published record saved.':status==='deleted'?'Record moved to trash.':'Draft saved.');await loadHistory().catch(e=>toast('Saved. Revision history could not refresh: '+e.message));
  }catch(e){error.textContent=e.message;saveState.textContent='Not saved · Your changes are still in this editor';dirty=true;}finally{buttons.forEach(b=>b.disabled=false);fields.forEach(([el,disabled])=>el.disabled=disabled);document.getElementById('editor-host').inert=false;if(dirty)storeDraft();}
 }
 form.onsubmit=e=>{e.preventDefault();save('published');};document.getElementById('save-draft').onclick=()=>save('draft');document.getElementById('trash-record')?.addEventListener('click',()=>{if(confirm('Move this record to trash? It will no longer be public. Revision history will be kept.'))save('deleted');});
 async function loadHistory(){
  if(!doc)return;const result=await api(`/api/documents/${kind}/${doc.id}/revisions`),host=document.getElementById('revisions');
  host.innerHTML=result.revisions.length?result.revisions.map(r=>`<div class="revision"><strong>Revision ${r.version}</strong> ${badge(r.status)}<small> · ${date(r.created_at)} · ${esc(r.username||'Archive user')}</small><p>${esc(r.title)}</p><div class="actions"><button type="button" class="small secondary" data-preview-revision="${r.id}">Preview revision</button><button type="button" class="small" data-restore-revision="${r.id}" ${+r.version===+doc.version?'disabled':''}>Restore revision</button></div><div class="paper richtext" data-revision="${r.id}" hidden></div></div>`).join(''):'<p class="muted">The next saved edit will preserve this document as revision 1.</p>';
  host.querySelectorAll('[data-preview-revision]').forEach(b=>b.onclick=()=>{const el=host.querySelector(`[data-revision="${b.dataset.previewRevision}"]`);el.hidden=!el.hidden;if(!el.hidden)el.innerHTML=safeHTML(result.revisions.find(r=>+r.id===+b.dataset.previewRevision).content);});
  host.querySelectorAll('[data-restore-revision]').forEach(b=>b.onclick=async()=>{if(!confirm('Restore this revision as a new saved version?'+(dirty?' Your unsaved changes will be replaced.':'')))return;try{await send(`/api/documents/${kind}/${doc.id}/restore`,{revision_id:+b.dataset.restoreRevision,version:doc.version});clearTimeout(timer);dirty=false;sessionStorage.removeItem(draftKey);location.reload();}catch(e){error.textContent=e.message;}});
 }
 form.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(!document.getElementById('save-draft').disabled)save(doc?.status==='published'?'published':'draft');}});
 window.addEventListener('beforeunload',()=>{if(dirty)storeDraft();});
 await loadHistory();
}
async function organizationEntry(){
 if(!requireLogin())return;
 const key=decodeURIComponent(path.split('/')[2]);title('Private organization');
 page(`<section class="panel privacy-entry"><h1>Private organization</h1><p>Enter the organization password to continue. Entry lasts up to eight hours in this signed-in session.</p><form id="enter-organization"><label>Organization password<input name="password" type="password" maxlength="256" autocomplete="current-password" required></label><p class="form-error" role="alert"></p><button class="primary">Enter organization</button></form></section>`);
 const form=document.getElementById('enter-organization');form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button');button.disabled=true;try{await send('/api/organizations/'+encodeURIComponent(key)+'/unlock',{password:form.elements.password.value});location.reload();}catch(e){form.querySelector('.form-error').textContent=e.message;button.disabled=false;}};
}
async function start(){
 const presentation=api('/api/site').then(presentSite).catch(()=>{});
 try{
  const [session]=await Promise.all([api('/api/me'),presentation]);user=session.user;window.redmontUser=user;
  if(user)document.getElementById('account-nav').innerHTML=`<a class="button small secondary" href="/moderation">${user.archive_admin||user.staff_access?'Staff Operations':'My cases'}</a>${user.staff_access?'<a class="button small secondary" href="/staff">Staff desk</a>':''}<a class="button small secondary" href="/account">${esc(user.username)}</a>`;
 }catch(e){await presentation;if(!['/','/login','/register','/reset-password','/ai-privacy'].includes(path)){page(errorMessage(e));return;}}
 try{
  if(path==='/')return await home();
  if(path==='/login')return await auth('login');
  if(path==='/register')return await auth('register');
  if(path==='/reset-password'||path==='/forgot-password')return await auth('reset');
  if(path==='/account')return await account();
  if(path==='/research'||path==='/research-host'){title(path==='/research'?'Website research':'Local Qwen host');page('<div id="research-root"></div>');return await mountResearch(document.getElementById('research-root'),user,{owner:path==='/research-host'});}
  if(path==='/organizations')return await listOrganizations();
  if(path==='/create-organization')return await createOrganization();
  if(path==='/create-page'||path==='/edit')return await editDocument();
  if(path==='/ai-privacy'){title('AI privacy policy');return page(aiPrivacyPolicy);}
  if(path==='/ai-history'){if(!requireLogin())return;title('Your AI history');return await promptHistoryPage({api,send,esc,page});}
  if(path==='/search')return await advancedSearch({api,send,page,esc,row,wireSearch,searchForm,sourceList,title,url});
  if(['/library','/settings','/help','/status'].includes(path))return await workspace({api,send,page,esc,row,title,path,user});
  let match=path.match(/^\/archive\/([^/]+)$/);if(match)return await archive(decodeURIComponent(match[1]));
  match=path.match(/^\/records\/(\d+)$/);if(match)return await displayDocument(await api('/api/documents/record/'+match[1]));
  match=path.match(/^\/organizations\/([^/]+)\/([^/]+)$/);if(match)return await displayDocument(await api(`/api/organization-page/${encodeURIComponent(decodeURIComponent(match[1]))}/${encodeURIComponent(decodeURIComponent(match[2]))}`));
  match=path.match(/^\/organizations\/([^/]+)$/);if(match)return await organizationPage(decodeURIComponent(match[1]));
  page('<h1>Page not found</h1><p><a href="/">Return to the archive →</a></p>');
 }catch(e){if(e.status===423&&path.startsWith('/organizations/'))return await organizationEntry();title('Unable to open this page');page(`<div class="page-intro"><h1>Unable to open this page</h1>${errorMessage(e)}<div class="actions"><a class="button secondary" href="/">Return to archive</a><a class="button primary" href="/account">Your account</a></div></div>`);}
}
watchCodeShortcut(async () => {
 try{
  const {open}=await send('/api/code-workspace/entry',{keys:codeSequence});
  location.assign(open);
 }catch(error){toast(error.message);}
});
enhance({api,send,esc,toast,download,copy,getUser:()=>user,getSite:()=>site});
start();
