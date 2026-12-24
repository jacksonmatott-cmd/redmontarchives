import {isAdmin,fail,requireUser} from './security.js';
import {activeStaff} from './staff-controls.js';
import {requireDocument} from './documents.js';
import {id,text,pick,version,changed,notice} from './hub-data.js';
import {moderationActor} from './moderation-api.js';
import {leaveSQL} from './sanctions.js';
export async function hubStaffAccess(db,user){const staff=await activeStaff(db,user);return {staff,review:isAdmin(user)||Boolean(staff&&['moderator','editorial'].includes(staff.role)),owner:isAdmin(user)};}
export async function staffRoutes(path,method,db,user,body,q){
 requireUser(user);const a=await hubStaffAccess(db,user);if(!a.staff&&!a.owner)fail(403,'Active staff access required.');
 if(method==='POST'&&!a.owner&&!(await db.prepare(`SELECT id FROM users u WHERE u.id=? AND ${leaveSQL('u')}`).bind(user.id).first()))fail(403,'Staff changes are paused during your approved full leave.');
 if(path==='/staff/submissions'&&method==='GET'){
  if(!a.review)fail(403,'Submission review is unavailable for your role.');const stage=q.get('stage');if(stage)pick(stage,['draft','submitted','changes','accepted','rejected','withdrawn','published']);
  return {items:(await db.prepare(`SELECT s.*,u.username FROM ra_hub_submissions s JOIN users u ON u.id=s.user_id WHERE s.stage<>'draft' ${stage?'AND s.stage=?':''} ORDER BY s.id DESC LIMIT 100`).bind(...(stage?[stage]:[])).all()).results};
 }
 let m=path.match(/^\/staff\/submissions\/(\d+)$/);
 if(m&&method==='POST'){
  if(!a.review)fail(403,'Submission review is unavailable for your role.');const old=await db.prepare('SELECT * FROM ra_hub_submissions WHERE id=?').bind(id(m[1])).first();if(!old||!['submitted','accepted'].includes(old.stage))fail(404,'Reviewable submission not found.');if(old.user_id===user.id)fail(403,'Another staff member must review your submission.');version(body.version,old.version);
  const stage=pick(body.stage,['accepted','changes','rejected','published']),feedback=text(body.feedback,'Review feedback',2000);let record=null;
  if(stage==='published'){if(!a.owner||old.stage!=='accepted')fail(403,'Only the archive owner can link an accepted submission to a published record.');record=id(body.record_id);await requireDocument(db,null,'record',record);}
  changed(await db.prepare('UPDATE ra_hub_submissions SET stage=?,feedback=?,published_record_id=?,version=version+1,updated_at=? WHERE id=? AND version=?').bind(stage,feedback,record,Date.now(),old.id,old.version).run());
  await notice(db,old.user_id,'submissions','Submission '+stage+': '+old.title,'/hub#submissions','submission:'+old.id+':'+(old.version+1));return {success:true};
 }
 if(path==='/staff/reports'&&method==='GET'){
  if(!a.review)fail(403,'Report review is unavailable for your role.');return {items:(await db.prepare('SELECT r.*,p.title,u.username FROM ra_hub_reports r JOIN ra_hub_org_posts p ON p.id=r.post_id JOIN users u ON u.id=r.reporter_user_id ORDER BY r.id DESC LIMIT 100').all()).results};
 }
 m=path.match(/^\/staff\/reports\/(\d+)$/);
 if(m&&method==='POST'){if(!a.review)fail(403,'Report review is unavailable for your role.');changed(await db.prepare('UPDATE ra_hub_reports SET status=?,decision=?,version=version+1 WHERE id=? AND version=?').bind(pick(body.status,['open','resolved']),text(body.decision,'Decision',2000),id(m[1]),body.version).run());return {success:true};}
 if(path==='/staff/handover'){
  if(method==='GET'){const search=text(q.get('q')||'','Search',100,true);return {items:(await db.prepare('SELECT h.*,u.username FROM ra_hub_handover h JOIN users u ON u.id=h.author_user_id WHERE instr(lower(h.title||h.body),lower(?))>0 ORDER BY pinned DESC,h.id DESC LIMIT 100').bind(search).all()).results};}
  if(method==='POST'){
   const title=text(body.title,'Handover title',160),value=text(body.body,'Handover',6000);if(body.id){const old=await db.prepare('SELECT * FROM ra_hub_handover WHERE id=?').bind(id(body.id)).first();if(!old||old.author_user_id!==user.id)fail(403,'You can edit only your own handover.');version(body.version,old.version);changed(await db.prepare('UPDATE ra_hub_handover SET title=?,body=?,version=version+1,updated_at=? WHERE id=? AND author_user_id=? AND version=?').bind(title,value,Date.now(),old.id,user.id,old.version).run());}else await db.prepare('INSERT INTO ra_hub_handover(author_user_id,title,body,created_at,updated_at) VALUES(?,?,?,?,?)').bind(user.id,title,value,Date.now(),Date.now()).run();return {success:true};
  }
 }
 m=path.match(/^\/staff\/handover\/(\d+)\/pin$/);
 if(m&&method==='POST'){const actor=await moderationActor(db,user);if(!actor.manage)fail(403,'Manager access required to pin a handover.');changed(await db.prepare('UPDATE ra_hub_handover SET pinned=?,version=version+1 WHERE id=? AND version=?').bind(body.pinned?1:0,id(m[1]),body.version).run());return {success:true};}
 fail(404,'Staff hub tool not found.');
}
