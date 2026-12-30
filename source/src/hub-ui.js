import DOMPurify from 'dompurify';
export const state={boot:null,route:'dashboard',query:new URLSearchParams(),selected:new Map(),refresh:async()=>{}};
export const $=(s,h=document)=>h.querySelector(s),$$=(s,h=document)=>[...h.querySelectorAll(s)];
export const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const rich=s=>DOMPurify.sanitize(s||'');
export const badge=s=>`<span class="badge">${esc(s)}</span>`;
export const empty=(title,body)=>`<div class="empty"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`;
export const date=n=>{if(!n)return '—';try{return new Intl.DateTimeFormat(undefined,{dateStyle:state.boot?.preferences?.data.date_style||'medium',timeZone:state.boot?.preferences?.data.timezone||'UTC'}).format(new Date(n));}catch{return '—';}};
export async function api(path,body){
 const r=await fetch(path.startsWith('/api/')?path:'/api/hub'+path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(30000),...(body!==undefined?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const result=await r.json().catch(()=>({error:'Unreadable response. Please retry.'}));if(!r.ok){const e=Error(result.error||'The request failed.');e.status=r.status;throw e;}return result;
}
export function toast(text){$('#hub-toast').textContent=text;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#hub-toast').textContent='',6500);}
export async function go(route){if(location.hash==='#'+route)await state.refresh();else location.hash=route;}
export const logged=()=>{if(state.boot.user)return true;modal('Log in to your workspace',`<p>Your notes, collections, memberships and research stay with your Archives account.</p><a class="button primary" href="/login?next=${encodeURIComponent('/hub'+location.hash)}">Log in</a>`);return false;};
export function modal(title,html){$('#hub-modal-title').textContent=title;$('#hub-modal-body').innerHTML=html;$('#hub-modal').showModal();return $('#hub-modal-body');}
export function close(){ $('#hub-modal').close(); }
export function act(selector,work,root=document){$$(selector,root).forEach(b=>b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await work(b);}catch(e){toast(e.message);}finally{b.disabled=false;}});}
export function options(values,selected=''){return Object.entries(values).map(([v,label])=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(label)}</option>`).join('');}
export function field(name,def,value){const d=typeof def==='string'?{label:def}:def,t=d.type||'text',label=d.label||name;let control;
 if(t==='checkbox')return `<label class="check"><input name="${name}" type="checkbox" ${value?'checked':''}>${esc(label)}</label>`;
 if(t==='select')control=`<select name="${name}" aria-label="${esc(label)}">${options(d.options,value)}</select>`;
 else if(t==='textarea')control=`<textarea name="${name}" rows="${d.rows||4}" maxlength="${d.max||12000}" ${d.required?'required':''}>${esc(value||'')}</textarea>`;
 else control=`<input name="${name}" type="${t==='tags'?'text':t==='datetime'?'datetime-local':t}" value="${esc(t==='tags'?(value||[]).join(', '):t==='datetime'&&value?String(value).slice(0,16):value??'')}" ${d.required?'required':''} ${d.max&&t!=='number'?'maxlength="'+d.max+'"':''} ${t==='number'?'min="'+(d.min??0)+'" max="'+(d.max??10000)+'"':''} ${d.placeholder?'placeholder="'+esc(d.placeholder)+'"':''}>`;
 return `<label>${esc(label)}${control}</label>`;
}
export function formData(form,defs){const fd=new FormData(form),out={};for(const [k,raw]of Object.entries(defs)){const d=typeof raw==='string'?{}:raw,t=d.type;let value=fd.get(k);if(t==='checkbox')value=fd.has(k);if(t==='number')value=Number(value||0);if(t==='tags')value=String(value||'').split(',').map(x=>x.trim()).filter(Boolean);if(t==='datetime')value=value?new Date(value+'Z').toISOString():'';out[k]=value??'';}return out;}
export function openForm(title,defs,values,save,description=''){
 modal(title,`${description?'<p class="muted">'+esc(description)+'</p>':''}<form id="hub-dialog-form">${Object.entries(defs).map(([k,d])=>field(k,d,values?.[k])).join('')}<p class="form-error" role="alert"></p><button class="primary">Save</button></form>`);
 const f=$('#hub-dialog-form');submit(f,async()=>{const route=await save(formData(f,defs));close();toast('Saved.');if(typeof route==='string')await go(route);else await state.refresh();});
}
export function submit(form,work){form.onsubmit=async e=>{e.preventDefault();if(form.dataset.busy)return;form.dataset.busy='1';const buttons=$$('button',form),before=buttons.map(b=>b.disabled);buttons.forEach(b=>b.disabled=true);let error=$('.form-error',form);if(!error){error=document.createElement('p');error.className='form-error';error.setAttribute('role','alert');form.append(error);}error.textContent='';try{await work(form);}catch(e){error.textContent=e.message;}finally{delete form.dataset.busy;buttons.forEach((b,i)=>b.disabled=before[i]);}};}
export function download(name,value,type='application/json'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([typeof value==='string'?value:JSON.stringify(value,null,2)],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
export async function copy(value){try{await navigator.clipboard.writeText(value);toast('Copied.');}catch{modal('Copy text','<textarea id="copy-text" rows="8" readonly>'+esc(value)+'</textarea>');$('#copy-text').select();}}
export const itemDefs={note:{title:{label:'Note title',required:true,max:160},content:{label:'Private note',type:'textarea',max:12000}},snippet:{title:{label:'Template title',required:true,max:160},category:{label:'Category',max:60},prompt:{label:'Prompt text',type:'textarea',required:true,max:2000}},thread:{title:{label:'Research thread title',required:true,max:160},description:{label:'Research aim',type:'textarea',max:500}},collection:{title:{label:'Collection title',required:true,max:160},description:{label:'Description',type:'textarea',max:1000},color:{label:'Accent color',type:'color'},visibility:{label:'Sharing',type:'select',options:{private:'Only me',public:'Anyone with the collection link'}}}};
export function editItem(kind,item){if(!logged())return;openForm(item?'Edit '+kind:'New '+kind,itemDefs[kind],{color:'#b68b36',visibility:'private',...item?.data,title:item?.title||''},async v=>{const {title,...data}=v;const result=await api('/items',{kind,title,data,...(item?{id:item.id,version:item.version}:{})});if(!item&&kind==='collection')return 'collection/'+result.item.id;if(!item&&kind==='thread')return 'ai/'+result.item.id;});}
export async function itemState(item,field,value){await api('/items/'+item.id+'/state',{field,value,version:item.version});await state.refresh();}
export const refs=()=>[...state.selected.values()].map(d=>({kind:d.kind,id:d.id}));
export const sourceKey=d=>d.kind+':'+d.id;
export const button=(label,attr='',cls='')=>`<button ${attr} class="${cls}">${esc(label)}</button>`;
