import {requireOrgAccess} from './org-privacy.js';
import {fail,requireUser} from './security.js';
import {requireDocument,organization,publicDocument} from './documents.js';
import {id,text,uuid,pick,color,tags,webURL,flag,parse,changed,ownItem,version} from './hub-data.js';

export const preferenceDefaults={density:'comfortable',timezone:'UTC',date_style:'medium',landing:'dashboard',reduced_motion:false,contrast:'standard',notify_records:true,notify_organizations:true,notify_membership:true,notify_submissions:true};
function preferences(v){
 let tz=text(v.timezone,'Time zone',80);try{new Intl.DateTimeFormat('en',{timeZone:tz}).format();}catch{fail(400,'Choose a valid time zone, such as America/New_York.');}
 return {density:pick(v.density,['comfortable','compact']),timezone:tz,date_style:pick(v.date_style,['short','medium','long']),landing:pick(v.landing,['dashboard','explore','collections','organizations','ai','notes']),reduced_motion:flag(v.reduced_motion),contrast:pick(v.contrast,['standard','high']),...Object.fromEntries(['records','organizations','membership','submissions'].map(k=>['notify_'+k,flag(v['notify_'+k],true)]))};
}
export async function userPreferences(db,user){const r=user?await db.prepare('SELECT * FROM ra_hub_preferences WHERE user_id=?').bind(user.id).first():null;return {revision:r?.revision||0,data:{...preferenceDefaults,...JSON.parse(r?.data||'{}')}};}
function itemData(kind,v){
 if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'Enter item details.');
 if(kind==='note')return {content:text(v.content,'Note',12000,true)};
 if(kind==='snippet')return {prompt:text(v.prompt,'Prompt template',2000),category:text(v.category,'Template category',60,true)};
 if(kind==='search'){
  if(!v.filters||typeof v.filters!=='object'||Array.isArray(v.filters))fail(400,'Choose search filters.');
  const allowed=['q','title','exact','kind','category','organization','tag','language','creator','event_from','event_to','from','to','sort'];
  const filters={};for(const [k,value] of Object.entries(v.filters)){if(!allowed.includes(k))fail(400,'Unsupported saved search filter.');filters[k]=text(value,'Filter',200,true);}return {filters};
 }
 if(kind==='collection')return {description:text(v.description,'Collection description',1000,true),color:color(v.color||'#b68b36'),visibility:pick(v.visibility||'private',['private','public'])};
 return {description:text(v.description,'Thread description',500,true)};
}
export async function userRoutes(path,method,db,user,body,q){
 if(path==='/public-profile'&&method==='GET'){
  const r=await db.prepare("SELECT u.username,p.data FROM users u JOIN ra_hub_profiles p ON p.user_id=u.id WHERE u.username=? COLLATE NOCASE AND json_extract(p.data,'$.public')=1").bind(text(q.get('username'),'Username',80)).first();
  if(!r)fail(404,'Public profile not found.');return parse(r);
 }
 requireUser(user);
 if(path==='/profile'){
  const old=await db.prepare('SELECT * FROM ra_hub_profiles WHERE user_id=?').bind(user.id).first();
  if(method==='GET')return {username:user.username,revision:old?.revision||0,data:JSON.parse(old?.data||'{}')};
  if(method==='POST'){
   version(body.revision,old?.revision||0);const v=body.data||{},data={display_name:text(v.display_name,'Display name',80,true),bio:text(v.bio,'Biography',1000,true),interests:tags(v.interests||[]),website:webURL(v.website),color:color(v.color||'#b68b36'),public:flag(v.public)};
   const r=await db.prepare(`INSERT INTO ra_hub_profiles(user_id,revision,data) VALUES(?,1,?) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1,data=excluded.data WHERE revision=?`).bind(user.id,JSON.stringify(data),body.revision).run();changed(r);return {success:true};
  }
 }
 if(path==='/preferences'){
  const old=await userPreferences(db,user);if(method==='GET')return old;
  if(method==='POST'){version(body.revision,old.revision);const data=preferences(body.data||{});changed(await db.prepare('INSERT INTO ra_hub_preferences(user_id,revision,data) VALUES(?,1,?) ON CONFLICT(user_id) DO UPDATE SET revision=revision+1,data=excluded.data WHERE revision=?').bind(user.id,JSON.stringify(data),old.revision).run());return {success:true};}
 }
 if(path==='/items'&&method==='GET'){
  const kind=pick(q.get('kind')||'note',['note','search','snippet','thread','collection']),state=q.get('state')||'active',conditions=["user_id=? AND kind=?"],bind=[user.id,kind];
  pick(state,['active','archived','trash']);conditions.push(state==='trash'?'trashed=1':state==='archived'?'trashed=0 AND archived=1':'trashed=0 AND archived=0');
  const query=text(q.get('q')||'','Search',100,true);if(query){conditions.push('(instr(lower(title),lower(?))>0 OR instr(lower(data),lower(?))>0)');bind.push(query,query);}
  return {items:(await db.prepare('SELECT * FROM ra_hub_items WHERE '+conditions.join(' AND ')+' ORDER BY pinned DESC,updated_at DESC,id LIMIT 100').bind(...bind).all()).results.map(parse)};
 }
 if(path==='/items'&&method==='POST'){
  const kind=pick(body.kind,['note','search','snippet','thread','collection']),key=body.id?uuid(body.id):crypto.randomUUID(),title=text(body.title,'Title',160),data=itemData(kind,body.data||{}),at=Date.now();
  if(body.id){const old=await ownItem(db,user,key,kind);version(body.version,old.version);changed(await db.prepare('UPDATE ra_hub_items SET title=?,data=?,version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=?').bind(title,JSON.stringify(data),at,key,user.id,old.version).run());}
  else await db.prepare('INSERT INTO ra_hub_items(id,user_id,kind,title,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(key,user.id,kind,title,JSON.stringify(data),at,at).run();
  return {item:await ownItem(db,user,key)};
 }
 let m=path.match(/^\/items\/([a-f0-9-]+)(?:\/(state|duplicate))?$/i);
 if(m){const row=await ownItem(db,user,m[1]);
  if(method==='GET'&&!m[2])return {item:row};
  if(method==='POST'&&m[2]==='state'){
   version(body.version,row.version);const field=pick(body.field,['pinned','archived','trashed']),value=flag(body.value);
   changed(await db.prepare(`UPDATE ra_hub_items SET ${field}=?,version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=?`).bind(value?1:0,Date.now(),row.id,user.id,row.version).run());return {item:await ownItem(db,user,row.id)};
  }
  if(method==='POST'&&m[2]==='duplicate'){
   const key=crypto.randomUUID(),data={...row.data};if(row.kind==='collection')data.visibility='private';
   await db.batch([db.prepare('INSERT INTO ra_hub_items(id,user_id,kind,title,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(key,user.id,row.kind,(row.title+' (copy)').slice(0,160),JSON.stringify(data),Date.now(),Date.now()),db.prepare('INSERT INTO ra_hub_collection_items(collection_id,kind,document_id,note,position,added_at) SELECT ?,kind,document_id,note,position,? FROM ra_hub_collection_items WHERE collection_id=?').bind(key,Date.now(),row.id)]);return {item:await ownItem(db,user,key)};
  }
 }
 if(path==='/notifications'){
  if(method==='GET'){const family=q.get('family');if(family)pick(family,['records','organizations','membership','submissions']);return {items:(await db.prepare(`SELECT * FROM ra_hub_notifications WHERE user_id=? ${q.get('unread')==='1'?'AND read_at IS NULL':''} ${family?'AND family=?':''} ORDER BY id DESC LIMIT 100`).bind(user.id,...(family?[family]:[])).all()).results,unread:(await db.prepare('SELECT count(*) AS n FROM ra_hub_notifications WHERE user_id=? AND read_at IS NULL').bind(user.id).first()).n};}
  if(method==='POST'){if(body.all!==true)id(body.id);await db.prepare('UPDATE ra_hub_notifications SET read_at=? WHERE user_id=?'+(body.all===true?'':' AND id=?')).bind(Date.now(),user.id,...(body.all===true?[]:[body.id])).run();return {success:true};}
 }
 if(path==='/follows'){
  if(method==='GET'){
   const rows=(await db.prepare('SELECT * FROM ra_hub_follows WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id).all()).results,items=[];
   for(const r of rows)try{if(r.kind==='organization'){const org=await organization(db,r.target_id);if(org&&!org.deleted){await requireOrgAccess(db,user,org);items.push({...r,title:org.name,url:'/hub#organization/'+org.id});}}else{const d=publicDocument(r.kind,await requireDocument(db,null,r.kind,r.target_id));items.push({...r,title:d.title,url:d.url});}}catch{}
   return {items};
  }
  if(method==='POST'){
   const kind=pick(body.kind,['record','page','organization']),target=id(body.target_id),follow=flag(body.follow,true);
   if(follow){if(kind==='organization'){const o=await organization(db,target);if(!o||o.deleted)fail(404,'Organization not found.');await requireOrgAccess(db,user,o);}else await requireDocument(db,null,kind,target);
    await db.prepare('INSERT OR IGNORE INTO ra_hub_follows(user_id,kind,target_id,created_at) VALUES(?,?,?,?)').bind(user.id,kind,target,Date.now()).run();
   }else await db.prepare('DELETE FROM ra_hub_follows WHERE user_id=? AND kind=? AND target_id=?').bind(user.id,kind,target).run();return {success:true};
  }
 }
 if(path==='/dashboard'&&method==='GET'){
  const counts=(await db.prepare('SELECT kind,count(*) AS n FROM ra_hub_items WHERE user_id=? AND trashed=0 GROUP BY kind').bind(user.id).all()).results;
  const recent=(await db.prepare('SELECT id,kind,title,updated_at FROM ra_hub_items WHERE user_id=? AND trashed=0 ORDER BY updated_at DESC LIMIT 20').bind(user.id).all()).results;
  const orgs=(await db.prepare('SELECT id,name,slug FROM organizations WHERE owner_user_id=? ORDER BY name').bind(user.id).all()).results;
  return {counts,recent,organizations:orgs,submissions:(await db.prepare('SELECT count(*) AS n FROM ra_hub_submissions WHERE user_id=?').bind(user.id).first()).n};
 }
 if(path==='/export'&&method==='GET'){
  const items=(await db.prepare('SELECT * FROM ra_hub_items WHERE user_id=? ORDER BY id LIMIT 1001').bind(user.id).all()).results;
  const personal=(await db.prepare('SELECT * FROM ra_hub_personal WHERE user_id=? LIMIT 1001').bind(user.id).all()).results;
  const entries=(await db.prepare('SELECT c.* FROM ra_hub_collection_items c JOIN ra_hub_items i ON i.id=c.collection_id WHERE i.user_id=? ORDER BY c.collection_id,c.position LIMIT 1001').bind(user.id).all()).results;
  return {exported_at:new Date().toISOString(),username:user.username,preferences:await userPreferences(db,user),profile:parse(await db.prepare('SELECT * FROM ra_hub_profiles WHERE user_id=?').bind(user.id).first()),items:items.slice(0,1000).map(parse),personal:personal.slice(0,1000),collection_items:entries.slice(0,1000),truncated:items.length>1000||personal.length>1000||entries.length>1000};
 }
 return null;
}
