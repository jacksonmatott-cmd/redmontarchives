import {fail,isAdmin,requireUser,rateLimit} from './security.js';
import {privateJSON,positiveId,textField,beforeId} from './admin-data.js';
import {activeStaff,changeStaff} from './staff-controls.js';
import {caseTypes,typeMap,scopes,leaveTypes,references,caseState,archiveEffect,escalationMinutes} from './moderation-catalog.js';
import {accountAccessSQL,leaveSQL} from './sanctions.js';

const nowSQL="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const activeCase=`c.status='active' AND (c.expires_at IS NULL OR c.expires_at>${nowSQL})`;
const day=86400000;
const choose=(value,choices,label)=>Object.hasOwn(choices,value)?value:fail(400,'Choose a valid '+label+'.');
const optional=(value,label,max)=>textField(value??'',label,max,true);
const nonce=body=>{if(typeof body.mutation_id!=='string'||!/^[a-z0-9-]{36}$/i.test(body.mutation_id))fail(400,'Reload the form before submitting.');return body.mutation_id;};

export async function moderationActor(db,user){
 requireUser(user,true);const staff=await activeStaff(db,user),owner=isAdmin(user);
 const p=staff?await db.prepare('SELECT * FROM ra_mod_permissions WHERE user_id=?').bind(user.id).first():null;
 const manage=owner||Boolean(staff&&p?.can_manage),issue=manage||Boolean(staff&&(p?p.can_issue:staff.role==='moderator'));
 return {user,staff,owner,manage,issue,read:manage||issue||staff?.role==='moderator'};
}
function gate(a,permission){if(!a[permission])fail(403,'Your staff permissions do not include this action.');}
function staffOnly(a){if(!a.staff&&!a.owner)fail(403,'Active staff access required.');}
function guard(a,permission='issue',duty=true){
 if(a.owner)return '1=1';
 const role=permission==='manage'?"COALESCE(p.can_manage,0)=1":permission==='issue'?"(COALESCE(p.can_manage,0)=1 OR COALESCE(p.can_issue,s.role='moderator')=1)":'1=1';
 return `EXISTS(SELECT 1 FROM users gu JOIN ra_staff s ON s.user_id=gu.id
 LEFT JOIN ra_mod_permissions p ON p.user_id=gu.id LEFT JOIN ra_account_controls ac ON ac.user_id=gu.id
 LEFT JOIN ra_moderation_accounts ma ON ma.user_id=gu.id
 WHERE gu.id=${Number(a.user.id)} AND s.state='active' AND COALESCE(ac.suspended,0)=0
 AND COALESCE(ma.signup,'approved')='approved' AND ${accountAccessSQL('gu')} AND ${role} ${duty?'AND '+leaveSQL('gu'):''})`;
}
async function onDuty(db,a){
 if(a.owner)return;
 if(await db.prepare("SELECT id FROM ra_staff_leave WHERE user_id=? AND status='approved' AND kind<>'reduced' AND starts_at<=? AND ends_at>? LIMIT 1").bind(a.user.id,Date.now(),Date.now()).first())fail(403,'You are on approved leave. End the leave before performing moderation or starting a shift.');
}
function visibility(a){return a.manage?'1=1':a.read?`(c.classified=0 OR c.subject_user_id=${Number(a.user.id)})`:`c.subject_user_id=${Number(a.user.id)}`;}
function present(c,a){
 const out={...c,state:caseState(c),label:typeMap[c.type]?.label||c.type};
 out.evidence=JSON.parse(c.evidence_json);delete out.evidence_json;delete out.mutation_id;
 if(!a.manage)delete out.private_note;
 if(!a.read||(c.classified&&!a.manage)){out.evidence=[];delete out.issuer;delete out.issued_by;}
 return out;
}
const caseSelect='SELECT c.*,u.username AS issuer FROM ra_mod_cases c JOIN users u ON u.id=c.issued_by';
async function getCase(db,id,a){
 const c=await db.prepare(`${caseSelect} WHERE c.id=? AND ${visibility(a)}`).bind(positiveId(id,'case')).first();
 if(!c)fail(404,'Case not found in your workspace.');return c;
}
async function cases(db,q,a){
 const conditions=[`c.id<?`,visibility(a)],bindings=[beforeId(q)];
 const query=optional(q.get('q')||'','Search',100);
 if(query){conditions.push('(instr(lower(c.subject),lower(?))>0 OR CAST(c.id AS TEXT)=?)');bindings.push(query,query);}
 if(q.get('type')){choose(q.get('type'),typeMap,'case type');conditions.push('c.type=?');bindings.push(q.get('type'));}
 if(q.get('scope')){choose(q.get('scope'),scopes,'scope');conditions.push('c.scope=?');bindings.push(q.get('scope'));}
 if(q.get('state')){choose(q.get('state'),{active:1,expired:1,revoked:1},'status');conditions.push(q.get('state')==='active'?activeCase:q.get('state')==='revoked'?"c.status='revoked'":`c.status='active' AND c.expires_at<=${nowSQL}`);}
 const result=(await db.prepare(`${caseSelect} WHERE ${conditions.join(' AND ')} ORDER BY c.id DESC LIMIT 51`).bind(...bindings).all()).results;
 return {items:result.slice(0,50).map(c=>present(c,a)),next:result.length>50?result[49].id:null};
}
async function target(db,body){
 const scope=choose(body.scope,scopes,'scope'),subject=textField(body.subject,'Subject',100);
 if(scope==='archive'||scope==='staff'){
  const user=await db.prepare('SELECT id,username FROM users WHERE username=? COLLATE NOCASE').bind(subject).first();
  if(!user)fail(404,'Use an existing Archives username for an account or staff case.');
  if(scope==='staff'&&!await db.prepare("SELECT user_id FROM ra_staff WHERE user_id=? AND state<>'removed'").bind(user.id).first())fail(400,'Choose a staff member.');
  return {scope,subject:user.username,id:user.id,user};
 }
 return {scope,subject,id:null};
}
async function createCase(db,body,a){
 gate(a,'issue');await onDuty(db,a);
 const key=a.user.id+':'+nonce(body),type=choose(body.type,typeMap,'case type'),t=typeMap[type];
 const old=await db.prepare('SELECT * FROM ra_mod_cases WHERE mutation_id=?').bind(key).first();
 if(old)return {case:present(await getCase(db,old.id,a),a),repeated:true};
 const member=await target(db,body);
 if(member.user&&(isAdmin(member.user)||member.id===a.user.id))fail(403,'You cannot issue a case against yourself or the archive owner.');
 const staffTarget=Boolean(member.id&&await db.prepare("SELECT user_id FROM ra_staff WHERE user_id=? AND state<>'removed'").bind(member.id).first());
 const needsManager=t.senior||body.classified||body.locked||body.private_note||staffTarget;
 if(needsManager)gate(a,'manage');
 if(archiveEffect(type)&&member.scope!=='archive')fail(400,'Archive restrictions require an Archives account subject.');
 if(member.scope==='archive'&&!archiveEffect(type)&&!['warning','verbal-warning','comment'].includes(type))fail(400,'Choose an Archive restriction, warning or comment for this scope.');
 const reason=textField(body.reason,'Reason',2000),note=optional(body.private_note,'Private note',2000);
 if((body.classified!==undefined&&typeof body.classified!=='boolean')||(body.locked!==undefined&&typeof body.locked!=='boolean'))fail(400,'Classification and locking must be true or false.');
 const rule=optional(body.rule,'Rule reference',300),ds=optional(body.discretionary,'Discretionary reason',500);
 const evidence=body.evidence??[];
 if(!Array.isArray(evidence)||evidence.length>5||evidence.some(e=>typeof e!=='string'||e.length>1000))fail(400,'Attach up to five HTTPS evidence links.');
 for(const link of evidence){let u;try{u=new URL(link);}catch{fail(400,'Evidence must be an HTTPS link.');}if(u.protocol!=='https:'||u.username||u.password)fail(400,'Evidence must be an HTTPS link without credentials.');}
 if(!['comment','promotion','shr-note'].includes(type)&&!evidence.length)fail(400,'Add at least one evidence link before recording a punishment.');
 const minutes=body.minutes===null||body.minutes===''||body.minutes===undefined?null:Number(body.minutes);
 if(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>525600))fail(400,'Use a duration from 1 minute to 365 days, or choose no expiry.');
 if(['account-suspension','suspension','mute','chat-mute','chat-ban','tool-ban','extended-tool-ban','team-ban','extended-game-ban'].includes(type)&&minutes===null)fail(400,'This action requires a duration.');
 if(['account-ban','permanent-game-ban','unappealable-game-ban','permanent-blacklist','unappealable-blacklist'].includes(type)&&minutes!==null)fail(400,'Choose no expiry for a permanent action.');
 const at=Date.now(),execution=archiveEffect(type)?'enforced':'recorded';
 const result=await db.batch([
  db.prepare(`INSERT INTO ra_mod_cases(mutation_id,subject_user_id,subject,scope,type,reason,evidence_json,private_note,rule,discretionary,classified,locked,execution,issued_by,created_at,expires_at)
   SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard(a,needsManager?'manage':'issue')}
   AND (NOT EXISTS(SELECT 1 FROM ra_staff WHERE user_id=${member.id||0} AND state<>'removed') OR ${guard(a,'manage')})`)
   .bind(key,member.id,member.subject,member.scope,type,reason,JSON.stringify(evidence),note,rule,ds,body.classified?1:0,body.locked?1:0,execution,a.user.id,at,minutes===null?null:at+minutes*60000),
  db.prepare(`INSERT INTO ra_mod_events(case_id,actor_user_id,action,note,occurred_at,version)
   SELECT id,?,'created','Case recorded',?,1 FROM ra_mod_cases WHERE mutation_id=? AND changes()>0`).bind(a.user.id,at,key)
 ]);
 if(!result[0].meta.changes)fail(409,'Your staff access or leave status changed. Refresh and retry.');
 return {case:present(await getCase(db,result[0].meta.last_row_id,a),a)};
}
async function changeCase(db,id,body,a){
 gate(a,'issue');await onDuty(db,a);const c=await getCase(db,id,a),action=choose(body.action,{revoke:1,note:1,lock:1,unlock:1,confirm:1},'case action');
 if(body.version!==c.version)fail(409,'This case changed. Reopen it and retry.');
 const senior=action!=='note'||c.locked||c.classified||typeMap[c.type]?.senior||c.issued_by!==a.user.id;
 if(senior)gate(a,'manage');
 if(c.locked&&!a.owner)fail(403,'Only the archive owner can change a locked case.');
 if(action==='revoke'&&c.status==='revoked')fail(409,'This case is already revoked.');
 if(action==='confirm'&&(c.execution!=='recorded'||c.scope==='archive'))fail(400,'This case does not require external confirmation.');
 const note=textField(body.note,'Action reason or note',2000);
 const set=action==='revoke'?"status='revoked'":action==='lock'?'locked=1':action==='unlock'?'locked=0':action==='confirm'?"execution='confirmed'":'locked=locked';
 const at=Date.now();
 const result=await db.batch([
  db.prepare(`UPDATE ra_mod_cases SET ${set},version=version+1 WHERE id=? AND version=? AND ${guard(a,senior?'manage':'issue')}`).bind(c.id,c.version),
  db.prepare(`INSERT INTO ra_mod_events(case_id,actor_user_id,action,note,occurred_at,version) SELECT ?,?,?,?,?,? WHERE changes()>0`).bind(c.id,a.user.id,action,note,at,c.version+1)
 ]);
 if(!result[0].meta.changes)fail(409,'The case or staff access changed. Reopen and retry.');return {case:present(await getCase(db,c.id,a),a)};
}
function leaveDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail(400,'Choose valid leave dates.');
 const n=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==value)fail(400,'Choose valid leave dates.');return n;
}
async function requestLeave(db,body,a){
 staffOnly(a);const kind=choose(body.kind,leaveTypes,'leave type');let id=a.user.id;
 if(body.username){gate(a,'manage');const u=await db.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE').bind(textField(body.username,'Staff username',80)).first();if(!u)fail(404,'Staff account not found.');id=u.id;}
 if(kind.includes('forced'))gate(a,'manage');
 if(!await db.prepare("SELECT user_id FROM ra_staff WHERE user_id=? AND state='active'").bind(id).first())fail(400,'Leave requests require an active staff membership.');
 const start=leaveDate(body.start),end=leaveDate(body.end)+day,days=(end-start)/day,today=Math.floor(Date.now()/day)*day;
 if(start<today||start>today+365*day||days<1||days>90)fail(400,'Leave must start within the next year and last 1–90 days.');
 const reason=textField(body.reason,'Leave reason',1500);
 const at=Date.now(),result=await db.batch([
 db.prepare(`INSERT INTO ra_staff_leave(user_id,kind,requested_by,starts_at,ends_at,reason,created_at)
 SELECT ?,?,?,?,?,?,? WHERE ${guard(a,body.username||kind.includes('forced')?'manage':'staff',false)} AND NOT EXISTS(SELECT 1 FROM ra_staff_leave WHERE user_id=?
 AND status IN ('pending','approved') AND starts_at<? AND ends_at>?)`).bind(id,kind,a.user.id,start,end,reason,at,id,end,start),
 db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at,actor_user_id) SELECT 'moderation.leave.request',CAST(last_insert_rowid() AS TEXT),?,? WHERE changes()>0`).bind(at,a.user.id)
 ]);
 if(!result[0].meta.changes)fail(409,'These dates overlap an existing leave request, or your staff access changed.');return {id:result[0].meta.last_row_id};
}
async function changeLeave(db,id,body,a){
 const row=await db.prepare('SELECT * FROM ra_staff_leave WHERE id=?').bind(positiveId(id,'leave request')).first();
 if(!row||(!a.manage&&row.user_id!==a.user.id))fail(404,'Leave request not found.');
 const action=choose(body.action,{approve:1,deny:1,cancel:1,end:1},'leave action');
 if(['approve','deny'].includes(action)){
  gate(a,'manage');await onDuty(db,a);if(row.user_id===a.user.id)fail(403,'Someone else must review your leave request.');
  if(row.status!=='pending')fail(409,'This leave has already been reviewed.');
  if(action==='approve'&&row.ends_at<=Date.now())fail(400,'These leave dates have already passed.');
 }else if(action==='cancel'&&!(row.status==='pending'||(row.status==='approved'&&row.starts_at>Date.now())))fail(409,'Only pending or scheduled requests can be cancelled.');
 else if(action==='end'&&(row.status!=='approved'||row.starts_at>Date.now()||row.ends_at<=Date.now()))fail(409,'Only current approved leave can be ended early.');
 if(['cancel','end'].includes(action)&&row.kind.includes('forced')&&(!a.manage||row.user_id===a.user.id))fail(403,'An independent manager must end or cancel forced leave.');
 if(body.version!==row.version)fail(409,'This leave changed. Refresh and retry.');
 const status={approve:'approved',deny:'denied',cancel:'cancelled',end:'ended'}[action],decision=textField(body.note,'Decision or update',1000);
 const at=Date.now(),result=await db.batch([
  db.prepare(`UPDATE ra_staff_leave SET status=?,decision=?,reviewer_user_id=?,version=version+1 WHERE id=? AND version=? AND ${guard(a,['approve','deny'].includes(action)?'manage':'staff',['approve','deny'].includes(action))}`)
   .bind(status,decision,a.user.id,row.id,row.version),
  db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at,actor_user_id) SELECT ?,?,?,? WHERE changes()>0`).bind('moderation.leave.'+action,String(row.id),at,a.user.id),
  ...(action==='approve'&&row.kind!=='reduced'?[db.prepare(`UPDATE ra_staff_shifts SET ended_at=?,note='Closed when leave began' WHERE user_id=? AND ended_at IS NULL AND EXISTS(SELECT 1 FROM ra_staff_leave WHERE id=? AND status='approved' AND starts_at<=? AND ends_at>?)`).bind(at,row.user_id,row.id,at,at)]:[])
 ]);
 if(!result[0].meta.changes)fail(409,'Leave or staff access changed. Refresh and retry.');return {success:true};
}
async function shifts(db,a,body,method){
 staffOnly(a);
 if(method==='GET')return {
  open_shift:await db.prepare('SELECT * FROM ra_staff_shifts WHERE user_id=? AND ended_at IS NULL').bind(a.user.id).first(),
  items:(await db.prepare(`SELECT s.*,u.username FROM ra_staff_shifts s JOIN users u ON u.id=s.user_id WHERE ${a.manage?'1=1':'s.user_id=?'} ORDER BY s.id DESC LIMIT 100`).bind(...(a.manage?[]:[a.user.id])).all()).results
 };
 const action=choose(body.action,{start:1,stop:1},'shift action');if(action==='start')await onDuty(db,a);
 const at=Date.now();let result;
 if(action==='start')result=await db.prepare(`INSERT INTO ra_staff_shifts(user_id,started_at) SELECT ?,? WHERE ${guard(a,'staff')} AND NOT EXISTS(SELECT 1 FROM ra_staff_shifts WHERE user_id=? AND ended_at IS NULL)`).bind(a.user.id,at,a.user.id).run();
 else result=await db.prepare(`UPDATE ra_staff_shifts SET ended_at=?,note=? WHERE user_id=? AND ended_at IS NULL AND ${guard(a,'staff',false)}`).bind(at,optional(body.note,'Shift summary',1000),a.user.id).run();
 if(!result.meta.changes)fail(409,'Your shift or staff access changed. Refresh and retry.');return {success:true};
}
async function roster(db,a,q){
 gate(a,'read');const text=optional(q.get('q')||'','Staff search',80),week=new Date();week.setUTCHours(0,0,0,0);week.setUTCDate(week.getUTCDate()-((week.getUTCDay()+6)%7));const since=week.getTime();
 const rows=(await db.prepare(`SELECT u.id,u.username,s.role,s.title,s.state,s.availability,
 COALESCE(p.can_issue,s.role='moderator') AS can_issue,COALESCE(p.can_manage,0) AS can_manage,
 COALESCE(p.weekly_minutes,0) AS weekly_minutes,COALESCE(p.department,'') AS department,
 (SELECT lv.kind FROM ra_staff_leave lv WHERE lv.user_id=u.id AND lv.status='approved' AND lv.starts_at<=? AND lv.ends_at>? LIMIT 1) AS leave_kind,
 (SELECT id FROM ra_staff_shifts sh WHERE sh.user_id=u.id AND sh.ended_at IS NULL) AS open_shift,
 (SELECT COALESCE(SUM(MAX(0,MIN(COALESCE(sh.ended_at,?),sh.started_at+86400000)-MAX(sh.started_at,?))),0)/60000 FROM ra_staff_shifts sh WHERE sh.user_id=u.id AND COALESCE(sh.ended_at,?)>?) AS minutes
 FROM ra_staff s JOIN users u ON u.id=s.user_id LEFT JOIN ra_mod_permissions p ON p.user_id=u.id WHERE instr(lower(u.username),lower(?))>0 ORDER BY u.username LIMIT 100`)
 .bind(Date.now(),Date.now(),Date.now(),since,Date.now(),since,text).all()).results;
 return {items:rows,week_start:since};
}
async function permissions(db,body,a){
 gate(a,'owner');
 if(body.action==='add')return changeStaff(db,'add-staff',{username:body.username,role:body.role});
 const id=positiveId(body.id,'staff account');
 if(!await db.prepare("SELECT user_id FROM ra_staff WHERE user_id=? AND state<>'removed'").bind(id).first())fail(404,'Staff account not found.');
 if(body.action==='pause'||body.action==='restore')return changeStaff(db,body.action==='pause'?'pause-staff':'restore-staff',{id});
 if(body.action!=='permissions')fail(400,'Choose a valid staffing action.');
 if(typeof body.can_issue!=='boolean'||typeof body.can_manage!=='boolean'||!Number.isInteger(body.weekly_minutes)||body.weekly_minutes<0||body.weekly_minutes>10080)fail(400,'Choose permissions and a weekly quota from 0 to 10,080 minutes.');
 const department=optional(body.department,'Department',80);
 await db.batch([db.prepare(`INSERT INTO ra_mod_permissions(user_id,can_issue,can_manage,weekly_minutes,department) VALUES(?,?,?,?,?)
 ON CONFLICT(user_id) DO UPDATE SET can_issue=excluded.can_issue,can_manage=excluded.can_manage,weekly_minutes=excluded.weekly_minutes,department=excluded.department`).bind(id,body.can_issue?1:0,body.can_manage?1:0,body.weekly_minutes,department),
 db.prepare('INSERT INTO ra_code_audit(action,resource_id,occurred_at,actor_user_id) VALUES(?,?,?,?)').bind('moderation.permissions',String(id),Date.now(),a.user.id)]);return {success:true};
}
async function appeals(db,a,method,body,id){
 if(method==='GET')return {items:(await db.prepare(`SELECT ap.*,c.subject,c.type,c.reason,c.classified,u.username,byu.username AS issuer FROM ra_mod_appeals ap
 JOIN ra_mod_cases c ON c.id=ap.case_id JOIN users u ON u.id=ap.user_id JOIN users byu ON byu.id=c.issued_by
 WHERE ${a.manage?'1=1':'ap.user_id=?'} ORDER BY ap.id DESC LIMIT 100`).bind(...(a.manage?[]:[a.user.id])).all()).results.map(row=>{if(!a.manage)delete row.issuer;return row;})};
 if(!id){
  const c=await getCase(db,body.case_id,a);
  if(c.subject_user_id!==a.user.id)fail(403,'You can only appeal a case attached to your Archives account.');
  if(c.status!=='active')fail(400,'This case has already been revoked.');
  const message=textField(body.message,'Appeal',2000);
  if(await db.prepare("SELECT id FROM ra_mod_appeals WHERE case_id=? AND user_id=? AND (status='pending' OR (status='rejected' AND reviewed_at>?))").bind(c.id,a.user.id,Date.now()-7*day).first())fail(409,'An appeal is pending, or its seven-day review cooldown is still active.');
  const r=await db.prepare('INSERT INTO ra_mod_appeals(case_id,user_id,message,created_at) VALUES(?,?,?,?)').bind(c.id,a.user.id,message,Date.now()).run();return {id:r.meta.last_row_id};
 }
 gate(a,'manage');await onDuty(db,a);
 const row=await db.prepare('SELECT ap.*,c.issued_by,c.version AS case_version,c.locked FROM ra_mod_appeals ap JOIN ra_mod_cases c ON c.id=ap.case_id WHERE ap.id=?').bind(positiveId(id,'appeal')).first();
 if(!row)fail(404,'Appeal not found.');
 if(row.user_id===a.user.id||row.issued_by===a.user.id)fail(403,'An independent reviewer must decide this appeal.');
 if(row.locked&&!a.owner)fail(403,'Only the owner can review a locked case.');
 if(row.status!=='pending'||body.version!==row.version)fail(409,'This appeal changed. Refresh and retry.');
 const status=choose(body.status,{accepted:1,rejected:1},'decision'),decision=textField(body.note,'Decision reason',2000),at=Date.now();
 const result=await db.batch([
  db.prepare(`UPDATE ra_mod_appeals SET status=?,decision=?,reviewer_user_id=?,reviewed_at=?,version=version+1 WHERE id=? AND version=? AND status='pending' AND ${guard(a,'manage')}
   AND EXISTS(SELECT 1 FROM ra_mod_cases WHERE id=? AND version=? AND (locked=0 OR ?=1))`).bind(status,decision,a.user.id,at,row.id,row.version,row.case_id,row.case_version,a.owner?1:0),
  db.prepare(`UPDATE ra_mod_cases SET status='revoked',version=version+1 WHERE id=? AND ?='accepted' AND EXISTS(SELECT 1 FROM ra_mod_appeals WHERE id=? AND reviewer_user_id=? AND reviewed_at=? AND status='accepted')`).bind(row.case_id,status,row.id,a.user.id,at),
  db.prepare(`INSERT INTO ra_mod_events(case_id,actor_user_id,action,note,occurred_at,version) SELECT id,?,'appeal-accepted',?,?,version FROM ra_mod_cases WHERE id=? AND changes()>0`).bind(a.user.id,decision,at,row.case_id)
 ]);
 if(!result[0].meta.changes)fail(409,'The case, appeal or staff access changed. Refresh and retry.');return {success:true};
}
export async function moderationAPI(request,env,user,body,url){
 const db=env.DB,a=await moderationActor(db,user),path=url.pathname.slice('/api/mod'.length),method=request.method,q=url.searchParams;
 if(method==='POST')await rateLimit(db,request,'moderation-write',60,900,String(a.user.id));
 if(path==='/profile'&&method==='GET')return privateJSON({user:a.user,owner:a.owner,staff:a.staff,can_manage:a.manage,can_issue:a.issue,can_read:a.read,types:caseTypes,scopes,leave_types:leaveTypes,references,escalation_minutes:escalationMinutes});
 if(path==='/cases'&&method==='GET')return privateJSON(await cases(db,q,a));
 if(path==='/cases'&&method==='POST')return privateJSON(await createCase(db,body,a));
 const detail=path.match(/^\/cases\/(\d+)$/);
 if(detail&&method==='GET'){
  const c=await getCase(db,detail[1],a),events=(await db.prepare('SELECT e.*,u.username FROM ra_mod_events e JOIN users u ON u.id=e.actor_user_id WHERE e.case_id=? ORDER BY e.id DESC LIMIT 100').bind(c.id).all()).results;
  return privateJSON({case:present(c,a),events:a.read&&(!c.classified||a.manage)?events:events.map(e=>({action:e.action,occurred_at:e.occurred_at}))});
 }
 if(detail&&method==='POST')return privateJSON(await changeCase(db,detail[1],body,a));
 if(path==='/leave'&&method==='GET'){
  staffOnly(a);return privateJSON({items:(await db.prepare(`SELECT lv.*,u.username FROM ra_staff_leave lv JOIN users u ON u.id=lv.user_id WHERE ${a.manage?'1=1':'lv.user_id=?'} ORDER BY lv.id DESC LIMIT 100`).bind(...(a.manage?[]:[a.user.id])).all()).results});
 }
 if(path==='/leave'&&method==='POST')return privateJSON(await requestLeave(db,body,a));
 const leave=path.match(/^\/leave\/(\d+)$/);if(leave&&method==='POST')return privateJSON(await changeLeave(db,leave[1],body,a));
 if(path==='/shifts'&&['GET','POST'].includes(method))return privateJSON(await shifts(db,a,body,method));
 if(path==='/roster'&&method==='GET')return privateJSON(await roster(db,a,q));
 if(path==='/roster'&&method==='POST')return privateJSON(await permissions(db,body,a));
 const appeal=path.match(/^\/appeals(?:\/(\d+))?$/);if(appeal&&['GET','POST'].includes(method))return privateJSON(await appeals(db,a,method,body,appeal[1]));
 if(path==='/overview'&&method==='GET'){
  const count=await db.prepare(`SELECT count(*) AS total,sum(CASE WHEN ${activeCase} THEN 1 ELSE 0 END) AS active FROM ra_mod_cases c WHERE ${visibility(a)}`).first();
  const counts=a.manage?await db.prepare("SELECT count(*) AS pending FROM ra_staff_leave WHERE status='pending'").first():{pending:0};
  return privateJSON({...count,pending_leave:counts.pending,now:Date.now()});
 }
 fail(404,'Moderation tool not found.');
}
