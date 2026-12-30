import {json,fail,requireUser,isAdmin,token,digest,rateLimit} from './security.js';

const day=86400000,leaseTime=300000;
const jobID=v=>{if(typeof v!=='string'||!/^[a-f0-9-]{36}$/.test(v))fail(400,'Invalid research request.');return v;};
export function websiteResults(value,limit=30){
 if(!Array.isArray(value)||value.length>30)fail(400,'Return a list of at most 30 websites.');
 const results=[],seen=new Set();
 for(const row of value){
  if(!row||Object.keys(row).some(k=>!['url','credibility'].includes(k))||typeof row.url!=='string'||row.url.length>2000||!Number.isInteger(row.credibility)||row.credibility<1||row.credibility>10)fail(400,'Each website must contain only url and credibility (1–10).');
  let url;try{url=new URL(row.url);}catch{fail(400,'Invalid website URL.');}
  const host=url.hostname.toLowerCase();
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!host.includes('.')||/[\[\]:]/.test(host)||/^\d+\.\d+\.\d+\.\d+$/.test(host)||/(?:^|\.)(?:localhost|local|internal|invalid|test)$/.test(host)||url.port&&!['80','443'].includes(url.port))fail(400,'Use public website links without credentials.');
  url.hash='';const key=url.href;
  if(!seen.has(key)){seen.add(key);results.push({url:key,credibility:row.credibility});}
 }
 return results.sort((a,b)=>b.credibility-a.credibility||a.url.localeCompare(b.url)).slice(0,limit);
}
const publicJob=row=>({id:row.id,prompt:row.prompt,status:row.status,websites:websiteResults(JSON.parse(row.results),row.max_websites),max_websites:row.max_websites,error:row.error,created_at:row.created_at});
async function hostSettings(db){return db.prepare('SELECT * FROM ra_research_host WHERE id=1').first();}
async function cleanup(db){
 await db.prepare('DELETE FROM ra_research_jobs WHERE id IN (SELECT id FROM ra_research_jobs WHERE expires_at<=? LIMIT 200)').bind(Date.now()).run();
 await db.prepare(`UPDATE ra_research_jobs SET status='failed',error='The local host could not finish this request. Please retry.',lease_hash='',updated_at=? WHERE status='processing' AND lease_until<? AND attempts>=3`).bind(Date.now(),Date.now()).run();
}
export async function createResearchJob(request,db,user,body){
 requireUser(user);await rateLimit(db,request,'research-submit',6,60,String(user.id));
 const access=await db.prepare(`SELECT s.paused,s.excerpts_only,c.assistant_blocked FROM ra_assistant_settings s LEFT JOIN ra_account_controls c ON c.user_id=? WHERE s.id=1`).bind(user.id).first();
 if(access?.assistant_blocked)fail(403,'Assistant access is restricted for this account.');
 if(access?.paused||access?.excerpts_only)fail(503,'AI website research is paused by the project owner.');
 if(body.consent!==true)fail(400,'Agree to send your prompt to the local research host and web search services.');
 const prompt=typeof body.prompt==='string'?body.prompt.trim():'';
 if(prompt.length<3||prompt.length>2000)fail(400,'Enter a research prompt of 3–2,000 characters.');
 const host=await hostSettings(db);
 if(!host.token_hash)fail(503,'The local Qwen host has not been paired yet.');
 if(Date.now()-host.last_seen>90000)fail(503,'The local Qwen computer is offline. Start the Redmont Qwen Host and retry.');
 const id=crypto.randomUUID(),now=Date.now();
 const r=await db.prepare(`INSERT INTO ra_research_jobs(id,user_id,prompt,max_websites,created_at,updated_at,expires_at)
  SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM ra_research_jobs WHERE user_id=? AND status IN ('queued','processing'))<3
  AND (SELECT count(*) FROM ra_research_jobs WHERE status IN ('queued','processing'))<100`)
  .bind(id,user.id,prompt,host.max_websites,now,now,now+30*day,user.id).run();
 if(!r.meta.changes)fail(429,'The research queue is full. Wait for an active request to finish.');
 return json({job:publicJob(await db.prepare('SELECT * FROM ra_research_jobs WHERE id=?').bind(id).first())},202);
}
async function hostAuth(request,db){
 const raw=request.headers.get('Authorization')||'';
 if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(raw))fail(401,'A research host token is required.');
 const hash=await digest(raw.slice(7)),host=await hostSettings(db);
 if(!host.token_hash||host.token_hash!==hash)fail(401,'The research host token was revoked or is invalid.');
 await db.prepare('UPDATE ra_research_host SET last_seen=? WHERE id=1 AND token_hash=?').bind(Date.now(),hash).run();
 return host;
}
export async function researchRoute(path,method,request,env,user,body){
 if(!path.startsWith('/api/research/'))return null;
 const db=env.DB,now=Date.now();
 if(path==='/api/research/status'&&method==='GET'){
  const host=await hostSettings(db);
  return json({paired:Boolean(host.token_hash),online:Boolean(host.token_hash&&now-host.last_seen<90000),max_websites:host.max_websites});
 }
 if(path.startsWith('/api/research/host/')){
  // This credential can only claim research jobs and submit link/score pairs.
  const host=await hostAuth(request,db);
  if(method!=='POST')fail(405,'Method not allowed.');
  if(path==='/api/research/host/claim'){
   await rateLimit(db,request,'research-host-claim',45,60,host.token_hash);await cleanup(db);
   const lease=token(),hash=await digest(lease);
   const row=await db.prepare(`UPDATE ra_research_jobs SET status='processing',lease_hash=?,lease_until=?,host_hash=?,attempts=attempts+1,updated_at=?
    WHERE id=(SELECT id FROM ra_research_jobs WHERE (status='queued' OR (status='processing' AND lease_until<?)) AND attempts<3 AND expires_at>? ORDER BY created_at,id LIMIT 1)
    AND EXISTS(SELECT 1 FROM ra_research_host WHERE id=1 AND token_hash=?)
    RETURNING id,prompt,max_websites`).bind(hash,now+leaseTime,host.token_hash,now,now,now,host.token_hash).first();
   return json({job:row?{...row,max_websites:Math.min(row.max_websites,host.max_websites),lease}:null,max_websites:host.max_websites});
  }
  if(path==='/api/research/host/heartbeat'){
   if(body.id){const r=await db.prepare(`UPDATE ra_research_jobs SET lease_until=?,updated_at=? WHERE id=? AND status='processing' AND lease_hash=? AND host_hash=? AND lease_until>?`)
    .bind(now+leaseTime,now,jobID(body.id),await digest(String(body.lease||'')),host.token_hash,now).run();if(!r.meta.changes)fail(409,'This job lease is no longer active.');}
   return json({success:true,max_websites:host.max_websites});
  }
  if(path==='/api/research/host/complete'){
   const row=await db.prepare('SELECT max_websites FROM ra_research_jobs WHERE id=?').bind(jobID(body.id)).first();if(!row)fail(404,'Research request not found.');
   const failed=body.failed===true,results=failed?[]:websiteResults(body.websites,Math.min(row.max_websites,host.max_websites));
   const r=await db.prepare(`UPDATE ra_research_jobs SET status=?,results=?,error=?,lease_hash='',updated_at=? WHERE id=? AND status='processing' AND lease_hash=? AND host_hash=? AND lease_until>?`)
    .bind(failed?'failed':'completed',JSON.stringify(results),failed?'Research could not finish. Check the local host and retry.':'',now,body.id,await digest(String(body.lease||'')),host.token_hash,now).run();
   if(!r.meta.changes)fail(409,'This job lease is no longer active.');return json({success:true});
  }
  fail(404,'Host action not found.');
 }
 if(path==='/api/research/settings'){
  requireUser(user);if(!isAdmin(user))fail(403,'Project owner access required.');
  const host=await hostSettings(db);
  if(method==='GET')return json({max_websites:host.max_websites,label:host.label,paired:Boolean(host.token_hash),online:host.token_hash&&now-host.last_seen<90000,last_seen:host.last_seen,revision:host.revision});
  if(method==='POST'){
   if(body.revision!==host.revision)fail(409,'Host settings changed. Refresh this page.');
   const limit=body.max_websites;if(!Number.isSafeInteger(limit)||limit<1||limit>30)fail(400,'Choose a website limit from 1 to 30.');
   const label=typeof body.label==='string'?body.label.trim():host.label;if(!label||label.length>80)fail(400,'Use a computer name of up to 80 characters.');
   const r=await db.prepare('UPDATE ra_research_host SET max_websites=?,label=?,revision=revision+1 WHERE id=1 AND revision=?').bind(limit,label,host.revision).run();
   if(!r.meta.changes)fail(409,'Host settings changed. Refresh this page.');
   await db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at) VALUES('admin.research-settings','local-qwen',?)`).bind(now).run();
   return json({success:true});
  }
 }
 if(['/api/research/pair','/api/research/revoke'].includes(path)&&method==='POST'){
  requireUser(user);if(!isAdmin(user))fail(403,'Project owner access required.');
  await rateLimit(db,request,'research-pair',10,900,String(user.id));
  const raw=path.endsWith('/pair')?token():'',hash=raw?await digest(raw):'';
  await db.batch([
   db.prepare('UPDATE ra_research_host SET token_hash=?,last_seen=0,revision=revision+1 WHERE id=1').bind(hash),
   db.prepare(`UPDATE ra_research_jobs SET status='queued',lease_hash='',host_hash='',lease_until=0,attempts=0,updated_at=? WHERE status='processing'`).bind(now),
   db.prepare('INSERT INTO ra_code_audit(action,resource_id,occurred_at) VALUES(?,?,?)').bind(raw?'admin.research-pair':'admin.research-revoke','local-qwen',now)
  ]);
  return json({success:true,...(raw?{token:raw}:{})});
 }
 if(path==='/api/research/jobs'){
  requireUser(user);await cleanup(db);
  if(method==='GET')return json({jobs:(await db.prepare('SELECT * FROM ra_research_jobs WHERE user_id=? ORDER BY created_at DESC,id LIMIT 50').bind(user.id).all()).results.map(publicJob)});
  if(method==='POST')return createResearchJob(request,db,user,body);
 }
 const m=path.match(/^\/api\/research\/jobs\/([^/]+)$/);
 if(m){
  requireUser(user);const row=await db.prepare('SELECT * FROM ra_research_jobs WHERE id=? AND user_id=? AND expires_at>?').bind(jobID(m[1]),user.id,now).first();if(!row)fail(404,'Research request not found.');
  if(method==='GET')return json({job:publicJob(row)});
  if(method==='DELETE'){
   await db.prepare('DELETE FROM ra_research_jobs WHERE id=? AND user_id=?').bind(row.id,user.id).run();return json({success:true});
  }
 }
 fail(404,'Research tool not found.');
}
