import {fail,requireUser} from './security.js';
import {organization,orgRole} from './documents.js';
import {id,text,tags,color,webURL,day,instant,pick,parse,version,changed,notice,flag} from './hub-data.js';
import {requireAllowed} from './moderation-controls.js';
import {requireOrgAccess,publicOrgSQL} from './org-privacy.js';
async function access(db,user,key,edit=false,owner=false){const o=await organization(db,id(key));if(!o||o.deleted)fail(404,'Organization not found.');await requireOrgAccess(db,user,o);const role=await orgRole(db,user,o);if(edit&&!(owner?role==='owner':['owner','editor'].includes(role)))fail(403,owner?'Organization owner access required.':'An organization owner or editor is required.');return {...o,role};}
function orgGuard(user,org,owner=false){return `EXISTS(SELECT 1 FROM organizations go LEFT JOIN ra_org_state gs ON gs.organization_id=go.id WHERE go.id=${org.id} AND COALESCE(gs.deleted,0)=0 AND (go.owner_user_id=${user.id}${owner?'':` OR EXISTS(SELECT 1 FROM ra_org_roles gr WHERE gr.organization_id=go.id AND gr.user_id=${user.id} AND gr.role='editor')`}))`;}
function profileData(v){const contact=text(v.contact_email,'Public contact email',200,true);if(contact&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))fail(400,'Enter a valid public contact email.');return {mission:text(v.mission,'Mission',2000,true),tagline:text(v.tagline,'Tagline',160,true),category:text(v.category,'Category',60,true),location:text(v.location,'Location',160,true),founded:day(v.founded),website:webURL(v.website),contact_email:contact,color:color(v.color||'#b68b36'),tags:tags(v.tags||[]),membership_open:flag(v.membership_open,true)};}
function postData(kind,v){
 const common={description:text(v.description,'Description',5000,true),url:webURL(v.url)};
 if(kind==='announcement')return {...common,expires:v.expires?instant(v.expires):''};
 if(kind==='resource')return {...common,category:text(v.category,'Resource category',80,true),visibility:pick(v.visibility||'public',['public','members'])};
 const starts=instant(v.starts),ends=instant(v.ends);if(ends<=starts)fail(400,'The event must end after it begins.');const capacity=Number(v.capacity||0);if(!Number.isInteger(capacity)||capacity<0||capacity>10000)fail(400,'Use an event capacity between 0 and 10,000.');return {...common,starts,ends,location:text(v.location,'Event location',300,true),capacity};
}
export async function organizationRoutes(path,method,db,user,body,q){
 if(path==='/organizations'&&method==='GET'){
  const conditions=['COALESCE(s.deleted,0)=0',publicOrgSQL('o')],bind=[];
  for(const field of ['category','location'])if(q.get(field)){conditions.push(`instr(lower(COALESCE(json_extract(p.data,'$.${field}'),'')),lower(?))>0`);bind.push(text(q.get(field),field,100));}
  if(q.get('tag')){conditions.push("EXISTS(SELECT 1 FROM json_each(json_extract(p.data,'$.tags')) WHERE lower(value)=lower(?))");bind.push(text(q.get('tag'),'Tag',40));}
  if(q.get('q')){conditions.push('(instr(lower(o.name),lower(?))>0 OR instr(lower(o.description),lower(?))>0)');const query=text(q.get('q'),'Organization search',100);bind.push(query,query);}
  const order=q.get('sort')==='newest'?'o.id DESC':'o.name COLLATE NOCASE';
  return {items:(await db.prepare(`SELECT o.id,o.name,o.slug,o.description,p.data FROM organizations o LEFT JOIN ra_org_state s ON s.organization_id=o.id LEFT JOIN ra_hub_org_profiles p ON p.organization_id=o.id WHERE ${conditions.join(' AND ')} ORDER BY ${order} LIMIT 200`).bind(...bind).all()).results.map(r=>({...r,data:JSON.parse(r.data||'{}')}))};
 }
 let m=path.match(/^\/organizations\/(\d+)(?:\/(profile|team|analytics|requests|leave|posts))?$/);
 if(m){
  const org=await access(db,user,m[1]),sub=m[2];
  if(!sub&&method==='GET')return {organization:org,profile:parse(await db.prepare('SELECT * FROM ra_hub_org_profiles WHERE organization_id=?').bind(org.id).first())||{revision:0,data:{}}};
  if(sub==='profile'&&method==='POST'){
   requireUser(user);await access(db,user,org.id,true,true);await requireAllowed(db,user,'publishing_blocked','Public organization changes are restricted for this account.');const old=await db.prepare('SELECT revision FROM ra_hub_org_profiles WHERE organization_id=?').bind(org.id).first();version(body.revision,old?.revision||0);
   changed(await db.prepare(`INSERT INTO ra_hub_org_profiles(organization_id,revision,data) SELECT ?,1,? WHERE ${orgGuard(user,org,true)} ON CONFLICT(organization_id) DO UPDATE SET revision=revision+1,data=excluded.data WHERE revision=?`).bind(org.id,JSON.stringify(profileData(body.data||{})),body.revision).run());return {success:true};
  }
  if(sub==='team'&&method==='GET'){
   requireUser(user);if(!org.role)fail(403,'Join the organization before opening its team directory.');
   return {owner:{id:org.owner_user_id,username:(await db.prepare('SELECT username FROM users WHERE id=?').bind(org.owner_user_id).first())?.username},items:(await db.prepare('SELECT u.id,u.username,r.role FROM ra_org_roles r JOIN users u ON u.id=r.user_id WHERE r.organization_id=? ORDER BY u.username LIMIT 500').bind(org.id).all()).results};
  }
  if(sub==='analytics'&&method==='GET'){
   await access(db,user,org.id,true,true);return {members:(await db.prepare('SELECT role,count(*) AS n FROM ra_org_roles WHERE organization_id=? GROUP BY role').bind(org.id).all()).results,pages:(await db.prepare("SELECT COALESCE(s.status,p.status) AS status,count(*) AS n FROM pages p LEFT JOIN ra_document_state s ON s.kind='page' AND s.document_id=p.id WHERE p.organization_id=? GROUP BY 1").bind(org.id).all()).results,posts:(await db.prepare('SELECT kind,status,count(*) AS n FROM ra_hub_org_posts WHERE organization_id=? GROUP BY kind,status').bind(org.id).all()).results,pending_requests:(await db.prepare("SELECT count(*) AS n FROM ra_hub_join_requests WHERE organization_id=? AND status='pending'").bind(org.id).first()).n};
  }
  if(sub==='requests'){
   requireUser(user);
   if(method==='GET'){const owner=org.role==='owner';return {items:(await db.prepare(`SELECT r.*,u.username FROM ra_hub_join_requests r JOIN users u ON u.id=r.user_id WHERE r.organization_id=? ${owner?'':'AND r.user_id=?'} ORDER BY r.id DESC LIMIT 100`).bind(org.id,...(owner?[]:[user.id])).all()).results};}
   if(method==='POST'){
    if(org.role)fail(409,'You already belong to this organization.');const p=await db.prepare('SELECT data FROM ra_hub_org_profiles WHERE organization_id=?').bind(org.id).first();if(JSON.parse(p?.data||'{}').membership_open===false)fail(403,'This organization is not accepting join requests.');
    if(await db.prepare("SELECT id FROM ra_hub_join_requests WHERE organization_id=? AND user_id=? AND status='pending'").bind(org.id,user.id).first())fail(409,'Your request is already pending.');
    const r=changed(await db.prepare("INSERT OR IGNORE INTO ra_hub_join_requests(organization_id,user_id,role,message,created_at) VALUES(?,?,?,?,?)").bind(org.id,user.id,pick(body.role,['viewer','editor']),text(body.message,'Introduction',1000),Date.now()).run());return {id:r.meta.last_row_id};
   }
  }
  if(sub==='leave'&&method==='POST'){
   requireUser(user);if(org.role==='owner')fail(403,'The organization owner cannot leave their own organization.');await db.prepare('DELETE FROM ra_org_roles WHERE organization_id=? AND user_id=?').bind(org.id,user.id).run();return {success:true};
  }
  if(sub==='posts'){
   const manage=q.get('manage')==='1'&&['owner','editor'].includes(org.role);const member=Boolean(org.role);
   if(method==='GET')return {items:(await db.prepare(`SELECT p.*,(SELECT count(*) FROM ra_hub_rsvp r WHERE r.event_id=p.id AND r.status='going') AS going,
    (SELECT status FROM ra_hub_rsvp r WHERE r.event_id=p.id AND r.user_id=?) AS my_rsvp FROM ra_hub_org_posts p WHERE p.organization_id=?
    ${manage?'':`AND p.status='published' AND (p.kind<>'resource' OR COALESCE(json_extract(p.data,'$.visibility'),'public')='public' OR ${member?1:0}=1)
    AND (p.kind<>'announcement' OR COALESCE(json_extract(p.data,'$.expires'),'')='' OR julianday(json_extract(p.data,'$.expires'))>julianday('now'))`}
    ${q.get('kind')?'AND p.kind=?':''} ORDER BY p.pinned DESC,p.updated_at DESC LIMIT 100`).bind(user?.id||0,org.id,...(q.get('kind')?[pick(q.get('kind'),['announcement','event','resource'])]:[])).all()).results.map(parse)};
   if(method==='POST'){
    requireUser(user);await access(db,user,org.id,true);const kind=pick(body.kind,['announcement','event','resource']),data=postData(kind,body.data||{}),title=text(body.title,'Title',200),status=pick(body.status||'draft',['draft','published','cancelled']),at=Date.now();flag(body.pinned);if(status==='published')await requireAllowed(db,user,'publishing_blocked','This account can save drafts but cannot publish organization content.');let key;
    if(body.id){const old=await db.prepare('SELECT * FROM ra_hub_org_posts WHERE id=? AND organization_id=? AND kind=?').bind(id(body.id),org.id,kind).first();if(!old)fail(404,'Organization post not found.');version(body.version,old.version);key=old.id;
     changed(await db.prepare(`UPDATE ra_hub_org_posts SET title=?,data=?,status=?,pinned=?,version=version+1,updated_at=? WHERE id=? AND organization_id=? AND version=? AND ${orgGuard(user,org)}`).bind(title,JSON.stringify(data),status,body.pinned?1:0,at,key,org.id,old.version).run());
    }else{const r=changed(await db.prepare(`INSERT INTO ra_hub_org_posts(organization_id,kind,title,data,status,pinned,author_user_id,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${orgGuard(user,org)}`).bind(org.id,kind,title,JSON.stringify(data),status,body.pinned?1:0,user.id,at,at).run());key=r.meta.last_row_id;}
    if(!org.is_private&&kind==='announcement'&&status==='published'&&(!data.expires||Date.parse(data.expires)>at))await db.prepare(`INSERT OR IGNORE INTO ra_hub_notifications(user_id,family,title,link,dedupe,created_at) SELECT f.user_id,'organizations',?,?,?,? FROM ra_hub_follows f LEFT JOIN ra_hub_preferences pref ON pref.user_id=f.user_id WHERE f.kind='organization' AND f.target_id=? AND COALESCE(json_extract(pref.data,'$.notify_organizations'),1)=1`).bind(org.name+': '+title,'/hub#organization/'+org.id,'announcement:'+key+':'+(body.id?body.version+1:1),at,org.id).run();
    return {post:parse(await db.prepare('SELECT * FROM ra_hub_org_posts WHERE id=?').bind(key).first())};
   }
  }
 }
 m=path.match(/^\/requests\/(\d+)$/);
 if(m&&method==='POST'){
  requireUser(user);const r=await db.prepare('SELECT * FROM ra_hub_join_requests WHERE id=?').bind(id(m[1])).first();if(!r)fail(404,'Join request not found.');const org=await access(db,user,r.organization_id);version(body.version,r.version);if(r.status!=='pending')fail(409,'This request has already been reviewed.');
  const action=pick(body.action,['approve','decline','withdraw']);if(action==='withdraw'){if(r.user_id!==user.id)fail(403,'Only the requester can withdraw this request.');}else await access(db,user,org.id,true,true);
  const role=action==='approve'?pick(body.role||r.role,['viewer','editor']):r.role,status={approve:'approved',decline:'declined',withdraw:'withdrawn'}[action],decision=text(body.decision,'Decision',1000,action==='withdraw');
  const results=await db.batch([db.prepare(`UPDATE ra_hub_join_requests SET status=?,decision=?,role=?,version=version+1 WHERE id=? AND version=? AND status='pending' ${action==='withdraw'?'AND user_id='+user.id:'AND '+orgGuard(user,org,true)}`).bind(status,decision,role,r.id,r.version),
   db.prepare(`INSERT INTO ra_org_roles(organization_id,user_id,role) SELECT organization_id,user_id,role FROM ra_hub_join_requests WHERE id=? AND status='approved' AND version=? AND changes()>0 ON CONFLICT(organization_id,user_id) DO UPDATE SET role=excluded.role`).bind(r.id,r.version+1)]);changed(results[0]);
  await notice(db,r.user_id,'membership',org.name+': request '+status,'/hub#organization/'+org.id,'join:'+r.id+':'+(r.version+1));return {success:true};
 }
 m=path.match(/^\/posts\/(\d+)\/(rsvp|attendees|report)$/);
 if(m){requireUser(user);const post=await db.prepare('SELECT * FROM ra_hub_org_posts WHERE id=?').bind(id(m[1])).first();if(!post)fail(404,'Post not found.');const org=await access(db,user,post.organization_id),data=JSON.parse(post.data);
  if(m[2]==='attendees'&&method==='GET'){await access(db,user,org.id,true);return {items:(await db.prepare('SELECT u.username,r.status,r.updated_at FROM ra_hub_rsvp r JOIN users u ON u.id=r.user_id WHERE r.event_id=? ORDER BY u.username LIMIT 500').bind(post.id).all()).results};}
  if(m[2]==='report'&&method==='POST'){
   if(post.status!=='published'||post.kind==='resource'&&data.visibility==='members'&&!org.role)fail(404,'Public post not found.');const r=await db.prepare('INSERT INTO ra_hub_reports(reporter_user_id,post_id,message,created_at) VALUES(?,?,?,?)').bind(user.id,post.id,text(body.message,'Report',2000),Date.now()).run();return {id:r.meta.last_row_id};
  }
  if(m[2]==='rsvp'&&method==='POST'){
   if(post.kind!=='event')fail(400,'Choose an event.');const status=pick(body.status,['going','maybe','cancelled']);
   if(status==='cancelled'){await db.prepare("UPDATE ra_hub_rsvp SET status='cancelled',updated_at=? WHERE event_id=? AND user_id=?").bind(Date.now(),post.id,user.id).run();return {success:true};}
   if(post.status!=='published'||Date.parse(data.ends)<Date.now())fail(400,'RSVP is closed for this event.');
   changed(await db.prepare(`INSERT INTO ra_hub_rsvp(event_id,user_id,status,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM ra_hub_org_posts p WHERE p.id=? AND p.status='published' AND json_extract(p.data,'$.ends')>? AND
    (?<>'going' OR COALESCE(json_extract(p.data,'$.capacity'),0)=0 OR (SELECT count(*) FROM ra_hub_rsvp r WHERE r.event_id=p.id AND r.status='going')<json_extract(p.data,'$.capacity') OR EXISTS(SELECT 1 FROM ra_hub_rsvp own WHERE own.event_id=p.id AND own.user_id=? AND own.status='going')))
    ON CONFLICT(event_id,user_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at`).bind(post.id,user.id,status,Date.now(),post.id,new Date().toISOString(),status,user.id).run());return {success:true};
  }
 }
 return null;
}
