import {fail,requireUser} from './security.js';
import {requireDocument,publicDocument} from './documents.js';
import {plainText,CATEGORIES,cleanContent,cleanSources} from './content.js';
import {id,text,pick,day,changed,version,parse,ownItem} from './hub-data.js';
import {requireAllowed} from './moderation-controls.js';
import {publicOrgSQL} from './org-privacy.js';

const publicSQL=`SELECT 'record' AS kind,d.id,d.title,d.category,d.content,d.updated_at,NULL AS organization_id,'' AS organization_slug,'' AS slug,u.username AS author
 FROM archive_records d LEFT JOIN ra_document_state s ON s.kind='record' AND s.document_id=d.id LEFT JOIN users u ON u.id=d.author_user_id WHERE COALESCE(s.status,'published')='published'
 UNION ALL SELECT 'page',d.id,d.title,'Organization',d.content,d.updated_at,o.id,o.slug,d.slug,'' FROM pages d JOIN organizations o ON o.id=d.organization_id
 LEFT JOIN ra_document_state s ON s.kind='page' AND s.document_id=d.id LEFT JOIN ra_org_state os ON os.organization_id=o.id
 WHERE COALESCE(s.status,d.status)='published' AND COALESCE(os.deleted,0)=0 AND ${publicOrgSQL('o')} AND NOT EXISTS(SELECT 1 FROM ra_page_holds h WHERE h.page_id=d.id)`;
const fromSQL=`FROM (${publicSQL}) x LEFT JOIN ra_hub_record_meta m ON m.kind=x.kind AND m.document_id=x.id LEFT JOIN ra_document_details md ON md.kind=x.kind AND md.document_id=x.id`;
export async function explore(db,q){
 const where=['1=1'],params=[],query=text(q.get('q')||'','Search',200,true),scope=q.get('title')==='1'?'x.title':"x.title||' '||x.content";
 for(const word of q.get('exact')==='1'?[query]:query.split(/\s+/).filter(Boolean).slice(0,8)){if(word){where.push(`instr(lower(${scope}),lower(?))>0`);params.push(word);}}
 for(const [field,expr] of Object.entries({kind:'x.kind',category:'x.category',organization:'CAST(x.organization_id AS TEXT)',language:"COALESCE(json_extract(m.data,'$.language'),'')"}))if(q.get(field)){if(field==='kind')pick(q.get(field),['record','page']);where.push(`${expr}=?`);params.push(text(q.get(field),field,100));}
 if(q.get('creator')){where.push("instr(lower(COALESCE(json_extract(m.data,'$.creators'),'')),lower(?))>0");params.push(text(q.get('creator'),'Creator',100));}
 if(q.get('tag')){where.push("EXISTS(SELECT 1 FROM json_each(COALESCE(md.tags,'[]')) WHERE lower(value)=lower(?))");params.push(text(q.get('tag'),'Tag',40));}
 for(const [key,expr,op] of [['from','substr(x.updated_at,1,10)','>='],['to','substr(x.updated_at,1,10)','<='],['event_from',"json_extract(m.data,'$.event_start')",'>='],['event_to',"json_extract(m.data,'$.event_start')",'<=']])if(q.get(key)){where.push(expr+op+'?');params.push(day(q.get(key),false));}
 const orders={updated:'x.updated_at DESC,x.kind,x.id DESC',title:'x.title COLLATE NOCASE,x.kind,x.id',event:"COALESCE(NULLIF(json_extract(m.data,'$.event_start'),''),'9999') ASC,x.kind,x.id"};
 const sort=q.get('sort')||'updated';pick(sort,Object.keys(orders));const offset=Number(q.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>100000)fail(400,'Invalid page offset.');
 const condition=' WHERE '+where.join(' AND '),count=await db.prepare('SELECT count(*) AS n '+fromSQL+condition).bind(...params).first();
 const rows=(await db.prepare(`SELECT x.*,md.summary,md.tags,m.data AS metadata ${fromSQL}${condition} ORDER BY ${orders[sort]} LIMIT 25 OFFSET ?`).bind(...params,offset).all()).results;
 const facets=(await db.prepare(`SELECT x.category,COALESCE(json_extract(m.data,'$.language'),'') AS language,count(*) AS n ${fromSQL}${condition} GROUP BY x.category,language LIMIT 200`).bind(...params).all()).results;
 return {items:rows.map(({content,metadata,...r})=>({...r,tags:JSON.parse(r.tags||'[]'),metadata:JSON.parse(metadata||'{}'),excerpt:r.summary||plainText(content).slice(0,350),url:r.kind==='record'?'/records/'+r.id:'/organizations/'+r.organization_slug+'/'+r.slug})),total:count.n,offset,limit:25,facets};
}
function metadata(v){const data={};for(const [key,label,max] of [['accession','Accession number',100],['creators','Creators',500],['language','Language code',40],['location','Record location',200],['rights','Rights statement',1000],['source_type','Source type',80],['series','Series',160],['edition','Edition',120]])data[key]=text(v[key],label,max,true);data.event_start=day(v.event_start);data.event_end=day(v.event_end);if(data.event_start&&data.event_end&&data.event_end<data.event_start)fail(400,'The event end must follow its start.');return data;}
export async function collectionView(db,user,key){
 const row=await db.prepare("SELECT * FROM ra_hub_items WHERE id=? AND kind='collection' AND trashed=0").bind(key).first();if(!row)fail(404,'Collection not found.');const own=row.user_id===user?.id,data=JSON.parse(row.data);if(!own&&data.visibility!=='public')fail(404,'Collection not found.');
 const entries=(await db.prepare('SELECT * FROM ra_hub_collection_items WHERE collection_id=? ORDER BY position,added_at,kind,document_id LIMIT 200').bind(row.id).all()).results,items=[];
 for(const e of entries)try{const doc=publicDocument(e.kind,await requireDocument(db,own?user:null,e.kind,e.document_id));items.push({kind:e.kind,id:e.document_id,title:doc.title,url:doc.url,excerpt:doc.excerpt,position:e.position,...(own?{note:e.note}:{})});}catch{}
 return {collection:{id:row.id,title:row.title,data,version:row.version,archived:row.archived},own,items};
}
export async function recordRoutes(path,method,db,user,body,q){
 if(path==='/explore'&&method==='GET')return explore(db,q);
 if(path==='/compare'&&method==='GET'){
  const refs=String(q.get('refs')||'').split(',').filter(Boolean);if(!refs.length||refs.length>4)fail(400,'Compare between one and four records.');const items=[];
  for(const ref of refs){const [kind,key]=ref.split(':');pick(kind,['record','page']);items.push(publicDocument(kind,await requireDocument(db,null,kind,id(key))));}return {items};
 }
 let m=path.match(/^\/records\/(record|page)\/(\d+)\/(metadata|history|relations|personal)$/);
 if(m){
  const [,kind,key,action]=m,n=id(key),doc=await requireDocument(db,user,kind,n,method==='POST'&&['metadata','relations'].includes(action)||action==='history');
  if(method==='POST'&&kind==='page'&&['metadata','relations'].includes(action)&&doc.state_status==='published')await requireAllowed(db,user,'publishing_blocked','This account can save drafts but cannot change published page research details.');
  if(action==='metadata'){
   const old=await db.prepare('SELECT * FROM ra_hub_record_meta WHERE kind=? AND document_id=?').bind(kind,n).first();
   if(method==='GET')return {data:JSON.parse(old?.data||'{}'),version:old?.version||0,can_edit:doc.can_edit};
   if(method==='POST'){
    version(body.version,old?.version||0);const data=JSON.stringify(metadata(body.data||{})),v=(old?.version||0)+1;
    const result=await db.batch([db.prepare('INSERT INTO ra_hub_record_meta(kind,document_id,version,data) VALUES(?,?,1,?) ON CONFLICT(kind,document_id) DO UPDATE SET version=version+1,data=excluded.data WHERE version=?').bind(kind,n,data,body.version),db.prepare('INSERT INTO ra_hub_meta_history(kind,document_id,version,data,actor_user_id,created_at) SELECT ?,?,?,?,?,? WHERE changes()>0').bind(kind,n,v,data,user.id,Date.now())]);changed(result[0]);return {success:true};
   }
  }
  if(action==='history'&&method==='GET')return {items:(await db.prepare('SELECT h.*,u.username FROM ra_hub_meta_history h JOIN users u ON u.id=h.actor_user_id WHERE kind=? AND document_id=? ORDER BY h.id DESC LIMIT 50').bind(kind,n).all()).results.map(parse)};
  if(action==='relations'){
   if(method==='GET'){const rows=(await db.prepare('SELECT * FROM ra_hub_relations WHERE kind=? AND document_id=? LIMIT 100').bind(kind,n).all()).results,items=[];for(const r of rows)try{const d=publicDocument(r.target_kind,await requireDocument(db,null,r.target_kind,r.target_id));items.push({id:r.id,type:r.type,title:d.title,url:d.url});}catch{}return {items};}
   if(method==='POST'){
    if(body.action==='remove'){await db.prepare('DELETE FROM ra_hub_relations WHERE id=? AND kind=? AND document_id=?').bind(id(body.id),kind,n).run();return {success:true};}
    const tk=pick(body.target_kind,['record','page']),ti=id(body.target_id),type=pick(body.type,['related','supersedes','mentions','source']);await requireDocument(db,user,tk,ti);if(tk===kind&&ti===n)fail(400,'Choose another record.');await db.prepare('INSERT OR IGNORE INTO ra_hub_relations(kind,document_id,target_kind,target_id,type) VALUES(?,?,?,?,?)').bind(kind,n,tk,ti,type).run();return {success:true};
   }
  }
  if(action==='personal'){
   requireUser(user);const old=await db.prepare('SELECT * FROM ra_hub_personal WHERE user_id=? AND kind=? AND document_id=?').bind(user.id,kind,n).first();
   if(method==='GET')return {personal:old||{progress:'unread',note:'',version:0}};
   if(method==='POST'){version(body.version,old?.version||0);changed(await db.prepare('INSERT INTO ra_hub_personal(user_id,kind,document_id,progress,note,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,kind,document_id) DO UPDATE SET progress=excluded.progress,note=excluded.note,version=version+1,updated_at=excluded.updated_at WHERE version=?').bind(user.id,kind,n,pick(body.progress,['unread','planned','reading','read']),text(body.note,'Private record note',4000,true),Date.now(),body.version).run());return {success:true};}
  }
 }
 if(path==='/personal'&&method==='GET'){
  requireUser(user);const rows=(await db.prepare('SELECT * FROM ra_hub_personal WHERE user_id=?'+(q.get('progress')?' AND progress=?':'')+' ORDER BY updated_at DESC LIMIT 100').bind(user.id,...(q.get('progress')?[pick(q.get('progress'),['unread','planned','reading','read'])]:[])).all()).results,items=[];
  for(const r of rows)try{const d=publicDocument(r.kind,await requireDocument(db,user,r.kind,r.document_id));items.push({...r,title:d.title,url:d.url});}catch{}return {items};
 }
 m=path.match(/^\/collections\/([a-f0-9-]+)(?:\/entries)?$/i);
 if(m){
  if(method==='GET')return collectionView(db,user,m[1]);
  if(method==='POST'){
   const row=await ownItem(db,user,m[1],'collection');version(body.version,row.version);if(row.trashed)fail(409,'Restore the collection first.');const kind=pick(body.kind,['record','page']),key=id(body.document_id),action=pick(body.action,['add','remove','update']);
   if(action!=='remove')await requireDocument(db,user,kind,key);
   if(action==='add'&&(await db.prepare('SELECT count(*) AS n FROM ra_hub_collection_items WHERE collection_id=?').bind(row.id).first()).n>=200)fail(400,'Collections support up to 200 entries.');
   const guard=db.prepare('UPDATE ra_hub_items SET version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=?').bind(Date.now(),row.id,user.id,row.version);let statement;
   if(action==='add')statement=db.prepare('INSERT OR IGNORE INTO ra_hub_collection_items(collection_id,kind,document_id,position,added_at) SELECT ?,?,?,COALESCE((SELECT max(position)+10 FROM ra_hub_collection_items WHERE collection_id=?),10),? WHERE changes()>0').bind(row.id,kind,key,row.id,Date.now());
   if(action==='remove')statement=db.prepare('DELETE FROM ra_hub_collection_items WHERE collection_id=? AND kind=? AND document_id=? AND changes()>0').bind(row.id,kind,key);
   if(action==='update'){const pos=Number(body.position);if(!Number.isSafeInteger(pos)||Math.abs(pos)>1000000)fail(400,'Invalid collection position.');statement=db.prepare('UPDATE ra_hub_collection_items SET note=?,position=? WHERE collection_id=? AND kind=? AND document_id=? AND changes()>0').bind(text(body.note,'Private item note',2000,true),pos,row.id,kind,key);}
   const result=await db.batch([guard,statement]);changed(result[0]);return collectionView(db,user,row.id);
  }
 }
 if(path==='/submissions'){
  requireUser(user);
  if(method==='GET')return {items:(await db.prepare('SELECT * FROM ra_hub_submissions WHERE user_id=? ORDER BY id DESC LIMIT 100').bind(user.id).all()).results};
  if(method==='POST'){
   const title=text(body.title,'Submission title',200),category=pick(body.category,CATEGORIES,'category'),content=cleanContent(text(body.content,'Submission content',100000)),sources=JSON.stringify(cleanSources(body.sources||[])),stage=pick(body.stage||'draft',['draft','submitted']);if(!plainText(content))fail(400,'Write some record content.');let key;
   if(body.id){const old=await db.prepare('SELECT * FROM ra_hub_submissions WHERE id=? AND user_id=?').bind(id(body.id),user.id).first();if(!old)fail(404,'Submission not found.');version(body.version,old.version);if(!['draft','changes','withdrawn'].includes(old.stage))fail(409,'This submission is in review and cannot be edited.');key=old.id;changed(await db.prepare('UPDATE ra_hub_submissions SET title=?,category=?,content=?,sources=?,stage=?,version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=?').bind(title,category,content,sources,stage,Date.now(),key,user.id,old.version).run());}
   else key=(await db.prepare('INSERT INTO ra_hub_submissions(user_id,title,category,content,sources,stage,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(user.id,title,category,content,sources,stage,Date.now(),Date.now()).run()).meta.last_row_id;
   return {submission:await db.prepare('SELECT * FROM ra_hub_submissions WHERE id=? AND user_id=?').bind(key,user.id).first()};
  }
 }
 m=path.match(/^\/submissions\/(\d+)\/withdraw$/);
 if(m&&method==='POST'){requireUser(user);changed(await db.prepare("UPDATE ra_hub_submissions SET stage='withdrawn',version=version+1,updated_at=? WHERE id=? AND user_id=? AND version=? AND stage IN ('submitted','draft','changes')").bind(Date.now(),id(m[1]),user.id,body.version).run());return {success:true};}
 return null;
}
