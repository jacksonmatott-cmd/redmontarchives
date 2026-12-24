import {fail,requireUser} from './security.js';
import {submitPrompt} from './assistant.js';
import {assistantKeys,codeConfiguration,seal,unseal} from './code-crypto.js';
import {assistantNoticeVersion} from './assistant-policy.js';
import {requireDocument,organization,saveDocument} from './documents.js';
import {plainText,cleanContent} from './content.js';
import {ownItem,uuid,id,text,pick} from './hub-data.js';

export const researchTasks={
 question:['Research question','Answer the question, distinguishing documented facts from general guidance.'],
 summary:['Source summary','Summarize the supplied material, retaining uncertainty and source attribution.'],
 keypoints:['Key points','Extract the most important findings and why each matters.'],
 chronology:['Chronology','Build a chronology of supported events. Mark uncertain or missing dates.'],
 people:['People and roles','Identify people, organizations and their documented roles. Do not invent biographical facts.'],
 places:['Place index','Identify locations and explain the documented context of each.'],
 glossary:['Glossary','Explain the important terms and abbreviations used in the material.'],
 comparison:['Evidence comparison','Compare the supplied accounts. State agreements and disagreements with attribution.'],
 gaps:['Evidence gaps','Identify inconsistencies, missing evidence, and claims needing verification.'],
 outline:['Document outline','Propose a well-organized outline based on the supplied material.'],
 questions:['Study questions','Create useful study questions with source-backed answer hints.'],
 plain:['Plain-language rewrite','Rewrite the supplied text clearly without changing its factual meaning.'],
 proofread:['Proofread','Suggest spelling, grammar and clarity edits. Preserve names, dates and factual claims.'],
 announcement:['Announcement draft','Draft an organization announcement from the facts supplied. Mark missing practical details.'],
 event:['Event brief','Draft an event brief with purpose, timing, location, participation and unresolved details.'],
 plan:['Research plan','Propose a practical research plan and the evidence needed to answer the question.']
};
const cutoff=()=>Date.now()-30*86400000;
const context=(message,user)=>'hub-message:'+message+':'+user;
async function keys(env){const config=codeConfiguration(env);if(!config)fail(503,'Encrypted AI research is temporarily unavailable. The existing owner workspace configuration is required.');return assistantKeys(config.key);}
async function readMessage(env,row){try{return JSON.parse(await unseal(await keys(env),context(row.id,row.user_id),row.ciphertext));}catch(e){if(e.status)throw e;fail(503,'The encrypted research message could not be read.');}}
export async function aiRoutes(path,method,request,env,user,body){
 requireUser(user);const db=env.DB;
 await db.prepare('DELETE FROM ra_hub_messages WHERE id IN (SELECT id FROM ra_hub_messages WHERE created_at<? LIMIT 500)').bind(cutoff()).run();
 if(path==='/ai/tasks'&&method==='GET')return {tasks:Object.entries(researchTasks).map(([id,[label]])=>({id,label})),noticeVersion:assistantNoticeVersion};
 let m=path.match(/^\/ai\/threads\/([a-f0-9-]+)\/(messages|ask|clear)$/i);
 if(m){const thread=await ownItem(db,user,m[1],'thread');
  if(method==='GET'&&m[2]==='messages'){
   const rows=(await db.prepare('SELECT * FROM ra_hub_messages WHERE thread_id=? AND user_id=? AND created_at>? ORDER BY created_at,id LIMIT 60').bind(thread.id,user.id,cutoff()).all()).results;
   const items=[];for(const r of rows)items.push({id:r.id,created_at:r.created_at,feedback:r.feedback,...await readMessage(env,r)});return {items};
  }
  if(method==='POST'&&m[2]==='clear'){await db.prepare('DELETE FROM ra_assistant_prompts WHERE user_id=? AND id IN (SELECT prompt_id FROM ra_hub_messages WHERE thread_id=? AND user_id=?)').bind(user.id,thread.id,user.id).run();return {success:true};}
  if(method==='POST'&&m[2]==='ask'){
   if(thread.archived||thread.trashed)fail(409,'Restore this thread before continuing.');
   if((await db.prepare('SELECT count(*) AS n FROM ra_hub_messages WHERE thread_id=?').bind(thread.id).first()).n>=60)fail(400,'Start a new thread after sixty exchanges, or clear this thread.');
   const task=pick(body.task||'question',Object.keys(researchTasks)),format=pick(body.format||'paragraphs',['paragraphs','bullets','table']),length=pick(body.length||'standard',['concise','standard','detailed']);
   let org=null;if(body.organization_id){org=await organization(db,id(body.organization_id));if(!org||org.deleted)fail(404,'Organization not found.');}
   const refs=body.records||[];if(!Array.isArray(refs)||refs.length>4)fail(400,'Choose up to four source records.');const providedSources=[];
   for(const ref of refs){const kind=pick(ref.kind,['record','page']),doc=await requireDocument(db,null,kind,id(ref.id));if(org&&(kind!=='page'||doc.organization_id!==org.id))fail(400,'Selected records must belong to the chosen organization.');providedSources.push({id:doc.id,kind,title:doc.title,url:kind==='record'?'/records/'+doc.id:'/organizations/'+doc.organization_slug+'/'+doc.slug,excerpt:plainText(doc.content).slice(0,3000)});}
   let note='';if(body.note_id){const n=await ownItem(db,user,body.note_id,'note');if(n.trashed)fail(404,'Note not found.');note=n.data.content.slice(0,6000);}
   const recent=(await db.prepare('SELECT * FROM ra_hub_messages WHERE thread_id=? AND user_id=? AND created_at>? ORDER BY created_at DESC LIMIT 3').bind(thread.id,user.id,cutoff()).all()).results;
   const history=[];for(const r of recent.reverse()){const msg=await readMessage(env,r);history.push({question:msg.question,answer:msg.answer.slice(0,1500)});}
   const question=text(body.question,'Question',1000);
   const response=await submitPrompt(request,env,user,{question,noticeVersion:body.noticeVersion},org,{research:true,instruction:researchTasks[task][1],providedSources,context:note,history,format,length});
   const result=await response.json(),key=crypto.randomUUID();
   const payload={question,answer:result.answer,sources:result.sources,mode:result.mode,grounding:result.grounding||'archive',task,format,length};
   const encrypted=await seal(await keys(env),context(key,user.id),JSON.stringify(payload));
   const saved=await db.batch([db.prepare(`INSERT INTO ra_hub_messages(id,thread_id,user_id,prompt_id,ciphertext,created_at)
    SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM ra_hub_messages WHERE thread_id=?)<60
    AND EXISTS(SELECT 1 FROM ra_hub_items WHERE id=? AND user_id=? AND archived=0 AND trashed=0)`)
    .bind(key,thread.id,user.id,result.prompt_id,encrypted,Date.now(),thread.id,thread.id,user.id),
    db.prepare('UPDATE ra_hub_items SET updated_at=? WHERE id=? AND user_id=? AND changes()>0').bind(Date.now(),thread.id,user.id)]);
   if(!saved[0].meta.changes){await db.prepare('DELETE FROM ra_assistant_prompts WHERE id=? AND user_id=?').bind(result.prompt_id,user.id).run();fail(409,'This thread is full or its state changed. Reopen it or start another thread.');}
   return {message:{id:key,created_at:Date.now(),feedback:0,...payload}};
  }
 }
 m=path.match(/^\/ai\/messages\/([a-f0-9-]+)\/(feedback|draft)$/i);
 if(m&&method==='POST'){
  const row=await db.prepare('SELECT * FROM ra_hub_messages WHERE id=? AND user_id=? AND created_at>?').bind(uuid(m[1]),user.id,cutoff()).first();if(!row)fail(404,'Research message not found.');
  if(m[2]==='feedback'){if(![-1,0,1].includes(body.value))fail(400,'Choose a feedback value.');await db.prepare('UPDATE ra_hub_messages SET feedback=? WHERE id=? AND user_id=?').bind(body.value,row.id,user.id).run();return {success:true};}
  const msg=await readMessage(env,row),kind=pick(body.kind,['record','page']);
  const title=text(body.title,'Draft title',200),slug=body.slug||title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80)||'research-draft';
  const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const content=msg.answer.split(/\n\s*\n/).map(p=>'<p>'+escape(p).replace(/\n/g,'<br>')+'</p>').join('');
  const doc=await saveDocument(db,user,kind,{title,category:body.category,organization_id:body.organization_id,slug,content:cleanContent(content),status:'draft',sources:msg.sources.map(s=>({title:s.title,url:new URL(s.url,new URL(request.url).origin).href}))});
  return {document:doc};
 }
 fail(404,'AI research tool not found.');
}
