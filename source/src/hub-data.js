import {fail,requireUser} from './security.js';
import {textField,positiveId} from './admin-data.js';
export const text=(v,label,max=1000,blank=false)=>textField(v??'',label,max,blank);
export const id=v=>positiveId(v,'ID');
export const uuid=v=>{if(typeof v!=='string'||!/^[a-f0-9-]{36}$/i.test(v))fail(400,'Choose a valid workspace item.');return v;};
export const pick=(v,choices,label='option')=>{if(typeof v!=='string'||!choices.includes(v))fail(400,'Choose a valid '+label+'.');return v;};
export const flag=(v,d=false)=>{if(v===undefined)return d;if(typeof v!=='boolean')fail(400,'Use true or false for this setting.');return v;};
export function webURL(v,blank=true){const s=text(v,'Website URL',1000,blank);if(!s&&blank)return '';let u;try{u=new URL(s);}catch{fail(400,'Enter a complete HTTPS website URL.');}if(u.protocol!=='https:'||u.username||u.password)fail(400,'Use an HTTPS URL without embedded credentials.');return u.href;}
export function day(v,blank=true){const s=text(v,'Date',10,blank);if(!s&&blank)return '';if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T00:00:00Z'))||new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)fail(400,'Choose a valid YYYY-MM-DD date.');return s;}
export function instant(v){const s=text(v,'Date and time',40);const n=Date.parse(s);if(!Number.isFinite(n))fail(400,'Choose a valid date and time.');return new Date(n).toISOString();}
export const tags=v=>{if(!Array.isArray(v)||v.length>12)fail(400,'Use up to twelve tags.');return [...new Set(v.map(x=>text(x,'Tag',40).toLowerCase()))];};
export const color=v=>{if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))fail(400,'Choose a six-digit color.');return v;};
export const parse=row=>row?{...row,...(row.data?{data:JSON.parse(row.data)}:{})}:null;
export function changed(r){if(!r.meta.changes)fail(409,'This item changed or is unavailable. Refresh before retrying.');return r;}
export function version(v,current){if(!Number.isSafeInteger(v)||v!==current)fail(409,'This item changed. Reopen it before saving.');}
export async function ownItem(db,user,key,kind){requireUser(user);const row=await db.prepare('SELECT * FROM ra_hub_items WHERE id=? AND user_id=?').bind(uuid(key),user.id).first();if(!row||kind&&row.kind!==kind)fail(404,'Workspace item not found.');return parse(row);}
export async function notice(db,userId,family,title,link,dedupe){
 if(!/^\/(?!\/)/.test(link))throw Error('Invalid notification link');
 return db.prepare(`INSERT OR IGNORE INTO ra_hub_notifications(user_id,family,title,link,dedupe,created_at)
 SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT json_extract(data,?) FROM ra_hub_preferences WHERE user_id=?),1)=1`)
 .bind(userId,family,title,link,dedupe,Date.now(),'$.notify_'+family,userId).run();
}
export async function notifyPublication(db,doc){
 if(doc.status!=='published')return;
 if(doc.organization_id&&await db.prepare('SELECT 1 FROM ra_org_privacy WHERE organization_id=? AND is_private=1').bind(doc.organization_id).first())return;
 if(doc.kind==='page'&&await db.prepare('SELECT page_id FROM ra_page_holds WHERE page_id=?').bind(doc.id).first())return;
 await db.prepare(`INSERT OR IGNORE INTO ra_hub_notifications(user_id,family,title,link,dedupe,created_at)
 SELECT DISTINCT f.user_id,'records',?,?,?,? FROM ra_hub_follows f LEFT JOIN ra_hub_preferences p ON p.user_id=f.user_id
 WHERE ((f.kind=? AND f.target_id=?) OR (f.kind='organization' AND f.target_id=?)) AND COALESCE(json_extract(p.data,'$.notify_records'),1)=1`)
 .bind('Updated: '+doc.title,doc.url,doc.kind+':'+doc.id+':'+doc.version,Date.now(),doc.kind,doc.id,doc.organization_id||0).run();
}
