import {fail,isAdmin,requireUser,digest,hashPassword,verifyPassword,validatePassword,rateLimit,json} from './security.js';

// Public indexes deliberately exclude private spaces, even for signed-in members.
export const publicOrgSQL=(alias='o')=>`NOT EXISTS(SELECT 1 FROM ra_org_privacy op WHERE op.organization_id=${alias}.id AND op.is_private=1)`;
export async function requireOrgAccess(db,user,org){
 if(!org)fail(404,'Organization not found.');
 const privacy=await db.prepare('SELECT is_private,revision FROM ra_org_privacy WHERE organization_id=?').bind(org.id).first();
 if(!privacy?.is_private||isAdmin(user)||user?.id===org.owner_user_id)return;
 if(user?.sessionHash&&await db.prepare('SELECT 1 FROM ra_org_entry WHERE organization_id=? AND session_hash=? AND revision=? AND expires_at>?').bind(org.id,user.sessionHash,privacy.revision,Date.now()).first())return;
 fail(423,'This organization is private. Enter its password to continue.');
}
export async function privacyValues(body,old={revision:0,password_hash:'',is_private:0}){
 if(typeof body.is_private!=='boolean')fail(400,'Choose public or private organization access.');
 if(body.password!==undefined&&(typeof body.password!=='string'||body.password.length>256))fail(400,'Enter a password of 8–256 characters.');
 const password=body.password||'';
 const hash=password?await hashPassword(validatePassword(password)):old.password_hash;
 if(body.is_private&&!hash)fail(400,'Set an entry password before making this organization private.');
 return {is_private:body.is_private?1:0,password_hash:body.is_private?hash:'',revision:old.revision+1};
}
export async function organizationPrivacyRoute(path,method,request,db,user,body,findOrg){
 const m=path.match(/^\/api\/organizations\/(?:(id)\/)?([^/]+)\/(privacy|unlock)$/);
 if(!m)return null;
 const org=await findOrg(db,decodeURIComponent(m[2]),m[1]?'id':'auto');
 if(!org||org.deleted)fail(404,'Organization not found.');
 const old=await db.prepare('SELECT * FROM ra_org_privacy WHERE organization_id=?').bind(org.id).first()||{revision:0,password_hash:'',is_private:0};
 if(m[3]==='unlock'&&method==='POST'){
  requireUser(user);await rateLimit(db,request,'org-entry-ip',30,900);await rateLimit(db,request,'org-entry',8,900,user.id+':'+org.id);
  if(old.is_private&&!await verifyPassword(String(body.password||'').slice(0,257),old.password_hash))fail(403,'Incorrect organization password.');
  if(!user.sessionHash)fail(401,'Log in again before entering this organization.');
  if(old.is_private){
   const r=await db.prepare(`INSERT INTO ra_org_entry(organization_id,session_hash,revision,expires_at)
    SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM ra_org_privacy WHERE organization_id=? AND revision=? AND password_hash=?)
    ON CONFLICT(organization_id,session_hash) DO UPDATE SET revision=excluded.revision,expires_at=excluded.expires_at`)
    .bind(org.id,user.sessionHash,old.revision,Date.now()+8*3600000,org.id,old.revision,old.password_hash).run();
   if(!r.meta.changes)fail(409,'Organization access changed. Enter the current password.');
  }
  return json({success:true});
 }
 requireUser(user);if(user.id!==org.owner_user_id&&!isAdmin(user))fail(403,'Organization owner access required.');
 if(method==='GET')return json({is_private:Boolean(old.is_private),password_set:Boolean(old.password_hash),revision:old.revision});
 if(method==='PUT'||method==='POST'){
  if(body.revision!==old.revision)fail(409,'Organization privacy changed. Refresh before saving.');
  const v=await privacyValues(body,old);
  const [r]=await db.batch([
   db.prepare(`INSERT INTO ra_org_privacy(organization_id,is_private,password_hash,revision) VALUES(?,?,?,1)
    ON CONFLICT(organization_id) DO UPDATE SET is_private=excluded.is_private,password_hash=excluded.password_hash,revision=revision+1 WHERE revision=?`)
    .bind(org.id,v.is_private,v.password_hash,old.revision),
   db.prepare(`INSERT INTO ra_audit(actor_user_id,organization_id,action,details)
    SELECT ?,?,'organization_privacy',? WHERE changes()>0`).bind(user.id,org.id,JSON.stringify({is_private:Boolean(v.is_private)}))
  ]);
  if(!r.meta.changes)fail(409,'Organization privacy changed. Refresh before saving.');
  // Entries are revision-bound; changing a password immediately invalidates old grants.
  return json({success:true,is_private:Boolean(v.is_private),revision:v.revision});
 }
 fail(405,'Method not allowed.');
}
