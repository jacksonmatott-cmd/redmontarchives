import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import {openDatabase} from '../tools/local-db.mjs';
import {ensureDatabase} from '../src/schema.js';
import {digest,hashPassword} from '../src/security.js';
import {migrations} from '../src/schema.generated.js';
import {caseTypes} from '../src/moderation-catalog.js';

async function fixture(t,previous=false){
 const db=openDatabase(':memory:',false);t.after(()=>db.close());
 if(previous){db.exec('CREATE TABLE ra_schema_migrations(id TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');for(const m of migrations.filter(m=>m.id<'006-'))db.batch([...m.statements.map(s=>db.prepare(s)),db.prepare('INSERT INTO ra_schema_migrations(id,checksum) VALUES(?,?)').bind(m.id,m.checksum)]);}
 else await ensureDatabase(db);
 const hash=await hashPassword('Moderation-Test-2026!');
 for(const name of ['kaelzvx','mod','manager','reviewer','reader','editor'])db.prepare('INSERT INTO users(username,password_hash) VALUES(?,?)').bind(name,hash).run();
 const users=Object.fromEntries(db.prepare('SELECT id,username FROM users').all().results.map(u=>[u.username,u]));
 for(const name of ['mod','manager','reviewer','editor'])db.prepare("INSERT INTO ra_staff(user_id,role) VALUES(?,?)").bind(users[name].id,name==='editor'?'editorial':'moderator').run();
 if(!previous)for(const name of ['manager','reviewer'])db.prepare('INSERT INTO ra_mod_permissions(user_id,can_issue,can_manage) VALUES(?,1,1)').bind(users[name].id).run();
 let calls=0;
 async function call(path,{method='GET',body,user='kaelzvx',origin}={}){
  const headers={'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.'+(++calls%250)};
  if(user){const value='moderation-test-session-'+users[user].id;db.prepare('INSERT OR IGNORE INTO sessions(user_id,session_token_hash,expires_at) VALUES(?,?,?)').bind(users[user].id,await digest(value),'2099-01-01T00:00:00Z').run();headers.Cookie='redmont_session='+value;}
  if(origin)headers.Origin=origin;
  const r=await worker.fetch(new Request('https://archives.test'+path,{method,headers,...(!['GET','HEAD'].includes(method)?{body:JSON.stringify(body||{})}:{})}),{DB:db,ASSETS:{fetch:()=>new Response('<!doctype html>Archives')}},{});
  const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}return {status:r.status,data,headers:r.headers};
 }
 return {db,users,call,post:(path,body,user)=>call('/api/mod'+path,{method:'POST',body,user}),create:(overrides={},user='kaelzvx')=>call('/api/mod/cases',{method:'POST',user,body:{mutation_id:crypto.randomUUID(),scope:'roblox',type:'warning',subject:'Roblox:12345',reason:'Test evidence of a policy violation.',evidence:['https://example.com/evidence'],...overrides}})};
}
function ok(r,status=200){assert.equal(r.status,status,JSON.stringify(r.data));return r.data;}
test('moderation upgrade preserves the previous release and installs one additive migration',async t=>{
 const f=await fixture(t,true);const id=f.users.reader.id;
 ok(await f.call('/api/health'));
 assert.equal(f.db.prepare('SELECT username FROM users WHERE id=?').bind(id).first().username,'reader');
 assert.equal(f.db.prepare('SELECT count(*) AS n FROM ra_schema_migrations').first().n,migrations.length);
 ok(await f.call('/api/health'));assert.equal(f.db.prepare('SELECT count(*) AS n FROM ra_schema_migrations').first().n,migrations.length);
});
test('catalog includes every public BloxCord log type and both supplied Stateview punishment structures',()=>{
 const names=new Set(caseTypes.map(t=>t.id));for(const name of ['kick','server-ban','game-ban','promotion','demotion','suspension','mute','comment','verbal-warning','warning','shr-note','staff-warning','termination','blacklist','chat-ban','tool-ban','rank-lock','team-ban','modcall-ban','item-removal','respawn','session-cancellation'])assert.ok(names.has(name),name);
 assert.equal(names.size,caseTypes.length);assert.ok(!names.has('minor-forced'));
});
test('authentication, role permissions and cross-site writes protect the moderation desk',async t=>{
 const f=await fixture(t);ok(await f.call('/api/mod/profile',{user:null}),401);
 assert.equal((await f.call('/moderation',{user:null})).status,302);assert.equal((await f.call('/moderation/app.js',{user:null})).status,404);
 ok(await f.create({},'reader'),403);ok(await f.create({},'editor'),403);ok(await f.create({},'mod'));
 ok(await f.create({type:'demotion'},'mod'),403);ok(await f.post('/roster',{action:'permissions',id:f.users.mod.id,can_manage:true,can_issue:true,weekly_minutes:30},'manager'),403);
 ok(await f.call('/api/mod/cases',{method:'POST',user:'mod',origin:'https://evil.test',body:{}}),403);
 ok(await f.create({scope:'archive',subject:'kaelzvx',type:'account-ban'}),403);ok(await f.create({scope:'staff',subject:'manager',type:'staff-warning'},'manager'),403);
 ok(await f.create({scope:'staff',subject:'reviewer',type:'staff-warning'},'mod'),403);
});
test('case inputs require evidence, finite durations, allowed scope and safe URLs',async t=>{
 const f=await fixture(t);
 for(const body of [{evidence:[]},{evidence:['javascript:alert(1)']},{evidence:['https://user:secret@example.com']},{minutes:'Infinity'},{minutes:-1},{type:'nonexistent'},{type:'account-ban'},{scope:'archive',subject:'reader',type:'game-ban'},{scope:'archive',subject:'missing',type:'account-ban'},{type:'suspension',minutes:null},{type:'permanent-game-ban',minutes:30}]){
  const r=await f.create(body);assert.ok([400,404].includes(r.status),JSON.stringify({body,result:r}));
 }
 const count=f.db.prepare('SELECT count(*) AS n FROM ra_mod_cases').first().n;assert.equal(count,0);
});
test('external cases are records, retries are idempotent, classifications and private notes do not leak',async t=>{
 const f=await fixture(t),key=crypto.randomUUID();const c=ok(await f.create({mutation_id:key,classified:true,private_note:'Manager secret',subject:'private-target'})).case;
 assert.equal(c.execution,'recorded');assert.equal(ok(await f.create({mutation_id:key})).case.id,c.id);
 assert.equal(ok(await f.call('/api/mod/cases',{user:'mod'})).items.length,0);
 ok(await f.call('/api/mod/cases/'+c.id,{user:'mod'}),404);
 const own=ok(await f.create({scope:'archive',subject:'reader',classified:true,private_note:'Never show this to the subject'})).case;
 const response=ok(await f.call('/api/mod/cases/'+own.id,{user:'reader'}));assert.equal(response.case.private_note,undefined);assert.deepEqual(response.case.evidence,[]);assert.equal(response.case.issuer,undefined);assert.doesNotMatch(JSON.stringify(response),/Never show/);
 ok(await f.post('/cases/'+c.id,{action:'confirm',note:'Confirmed manually in Roblox.',version:1}));
 assert.equal(ok(await f.call('/api/mod/cases/'+c.id)).case.execution,'confirmed');
});
test('case histories survive revocation, locked cases require owner and stale changes have no side effects',async t=>{
 const f=await fixture(t),c=ok(await f.create({locked:true})).case;
 ok(await f.post('/cases/'+c.id,{action:'revoke',note:'Not valid.',version:1},'manager'),403);
 ok(await f.post('/cases/'+c.id,{action:'unlock',note:'Ready for review.',version:1}));
 ok(await f.post('/cases/'+c.id,{action:'revoke',note:'Reviewed and reversed.',version:2},'manager'));
 ok(await f.post('/cases/'+c.id,{action:'note',note:'Stale update.',version:2}),409);
 const result=ok(await f.call('/api/mod/cases/'+c.id));assert.equal(result.case.reason,c.reason);assert.equal(result.case.state,'revoked');assert.equal(result.events.length,3);
 assert.equal(result.events.some(e=>e.note==='Stale update.'),false);
});
test('Archive suspensions enforce service access while preserving login and an independent appeal path',async t=>{
 const f=await fixture(t),c=ok(await f.create({scope:'archive',subject:'reader',type:'account-suspension',minutes:60},'manager')).case;
 assert.equal(c.execution,'enforced');ok(await f.call('/api/organizations?mine=1',{user:'reader'}),403);
 assert.equal(ok(await f.call('/api/me',{user:'reader'})).user.restricted,1);
 const appeal=ok(await f.post('/appeals',{case_id:c.id,message:'Please review this mistaken account restriction.'},'reader'));
 ok(await f.post('/appeals/'+appeal.id,{version:1,status:'accepted',note:'I issued this case.'},'manager'),403);
 ok(await f.post('/appeals/'+appeal.id,{version:1,status:'accepted',note:'The evidence does not support the restriction.'},'reviewer'));
 ok(await f.call('/api/organizations?mine=1',{user:'reader'}));
 assert.equal(ok(await f.call('/api/mod/cases/'+c.id)).case.state,'revoked');
});
test('expiry lifts only its own restriction and a publishing restriction leaves draft creation available',async t=>{
 const f=await fixture(t);const c=ok(await f.create({scope:'archive',subject:'reader',type:'account-suspension',minutes:1})).case;
 f.db.prepare('UPDATE ra_mod_cases SET expires_at=? WHERE id=?').bind(Date.now()-100,c.id).run();
 ok(await f.call('/api/organizations?mine=1',{user:'reader'}));assert.equal(ok(await f.call('/api/mod/cases?state=expired')).items.length,1);
 ok(await f.create({scope:'archive',subject:'reader',type:'organization-restriction',minutes:30}));
 ok(await f.call('/api/create-organization',{user:'reader',method:'POST',body:{name:'Blocked organization',slug:'blocked-organization'}}),403);
 f.db.prepare('INSERT INTO ra_account_controls(user_id,suspended) VALUES(?,1)').bind(f.users.reader.id).run();
 assert.equal(ok(await f.call('/api/me',{user:'reader'})).authenticated,false);
});
test('leave requests require separate review, protect reasons, reject overlaps and block on-duty tools',async t=>{
 const f=await fixture(t),today=new Date().toISOString().slice(0,10),end=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const id=ok(await f.post('/leave',{kind:'loa',start:today,end,reason:'Exams; coverage needed.'},'mod')).id;
 ok(await f.post('/leave',{kind:'loa',start:today,end,reason:'Overlap.'},'mod'),409);
 ok(await f.post('/leave/'+id,{action:'approve',version:1,note:'Self approved.'},'mod'),403);
 ok(await f.post('/leave/'+id,{action:'approve',version:1,note:'Coverage arranged.'},'manager'));
 ok(await f.create({},'mod'),403);ok(await f.post('/shifts',{action:'start'},'mod'),403);
 assert.equal(ok(await f.call('/api/mod/leave',{user:'editor'})).items.length,0);
 ok(await f.post('/leave/'+id,{action:'end',version:2,note:'Returned early.'},'mod'));
 ok(await f.create({},'mod'));ok(await f.post('/shifts',{action:'start'},'mod'));
 ok(await f.post('/leave',{kind:'minor-forced',start:today,end,reason:'Unauthorized forced leave.'},'mod'),403);
});
test('shift time is account scoped, quotas are owner managed, and reduced activity keeps tools available',async t=>{
 const f=await fixture(t),today=new Date().toISOString().slice(0,10),id=ok(await f.post('/leave',{kind:'reduced',start:today,end:today,reason:'Reduced coverage.'},'mod')).id;
 ok(await f.post('/leave/'+id,{action:'approve',version:1,note:'Approved reduced hours.'},'manager'));
 ok(await f.post('/shifts',{action:'start'},'mod'));ok(await f.post('/shifts',{action:'start'},'mod'),409);
 assert.equal(ok(await f.call('/api/mod/shifts',{user:'editor'})).items.length,0);
 f.db.prepare('UPDATE ra_staff_shifts SET started_at=? WHERE user_id=?').bind(Date.now()-120000,f.users.mod.id).run();
 ok(await f.post('/shifts',{action:'stop',note:'Reviewed logs.'},'mod'));
 ok(await f.post('/roster',{action:'permissions',id:f.users.mod.id,can_issue:true,can_manage:false,weekly_minutes:30,department:'Moderation'}));
 const row=ok(await f.call('/api/mod/roster')).items.find(x=>x.id===f.users.mod.id);assert.ok(row.minutes>=2);assert.equal(row.department,'Moderation');
});
test('ordinary members see only their own cases and appeals, including classified notices',async t=>{
 const f=await fixture(t),mine=ok(await f.create({scope:'archive',subject:'reader',type:'warning'})).case;ok(await f.create());
 assert.equal(ok(await f.call('/api/mod/cases',{user:'reader'})).items.length,1);
 ok(await f.post('/appeals',{case_id:mine.id,message:'Please investigate.'},'reader'));
 assert.equal(ok(await f.call('/api/mod/appeals',{user:'editor'})).items.length,0);
 ok(await f.call('/api/mod/roster',{user:'reader'}),403);
 const r=await f.call('/api/mod/cases',{method:'HEAD'});assert.equal(r.status,200);assert.equal(r.data,'');assert.equal(r.headers.get('cache-control'),'no-store');
});
test('publishing and correction restrictions affect their exact service without replacing manual permissions',async t=>{
 const f=await fixture(t),org=ok(await f.call('/api/create-organization',{method:'POST',user:'reader',body:{name:'Reader Society',slug:'reader-society'}}),201).organization;
 const c=ok(await f.create({scope:'archive',subject:'reader',type:'publishing-restriction',minutes:60})).case;
 const page={kind:'page',organization_id:org.id,title:'Reader page',slug:'reader-page',content:'<p>Draft content remains available.</p>',status:'published'};
 ok(await f.call('/api/documents',{method:'POST',user:'reader',body:page}),403);
 ok(await f.call('/api/documents',{method:'POST',user:'reader',body:{...page,status:'draft'}}),201);
 ok(await f.post('/cases/'+c.id,{action:'revoke',version:1,note:'Publishing restored.'}));
 const doc=ok(await f.call('/api/documents',{method:'POST',body:{kind:'record',title:'Sample public record',category:'Government',content:'<p>Published test record.</p>',status:'published'}}),201).document;
 ok(await f.create({scope:'archive',subject:'reader',type:'correction-restriction',minutes:60}));
 ok(await f.call(`/api/documents/record/${doc.id}/report`,{method:'POST',user:'reader',body:{message:'This record needs a correction.'}}),403);
});
test('forced leave requires independent management and scheduled leave can be cancelled',async t=>{
 const f=await fixture(t),today=new Date().toISOString().slice(0,10),future=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 const id=ok(await f.post('/leave',{username:'mod',kind:'minor-forced',start:today,end:today,reason:'Synthetic supported break.'},'manager')).id;
 ok(await f.post('/leave/'+id,{action:'approve',version:1,note:'Coverage approved.'},'reviewer'));
 ok(await f.post('/leave/'+id,{action:'end',version:2,note:'Attempted self-return.'},'mod'),403);
 ok(await f.post('/leave/'+id,{action:'end',version:2,note:'Independent return review complete.'},'reviewer'));
 const later=ok(await f.post('/leave',{kind:'loa',start:future,end:future,reason:'Scheduled absence.'},'mod')).id;
 ok(await f.post('/leave/'+later,{action:'approve',version:1,note:'Scheduled cover arranged.'},'manager'));
 ok(await f.post('/leave/'+later,{action:'cancel',version:2,note:'No longer needed.'},'mod'));
 const self=ok(await f.post('/leave',{kind:'loa',start:future,end:future,reason:'Manager absence.'},'manager')).id;
 ok(await f.post('/leave/'+self,{action:'approve',version:1,note:'Self review rejected.'},'manager'),403);
});
test('a downgraded issuer cannot use an idempotent retry to retrieve a classified case',async t=>{
 const f=await fixture(t),key=crypto.randomUUID();ok(await f.create({mutation_id:key,classified:true,private_note:'Restricted reasoning.'},'manager'));
 f.db.prepare('UPDATE ra_mod_permissions SET can_manage=0 WHERE user_id=?').bind(f.users.manager.id).run();
 ok(await f.create({mutation_id:key},'manager'),404);
});
test('a manager can still clock out when newer team history pushes the open shift off the page',async t=>{
 const f=await fixture(t);ok(await f.post('/shifts',{action:'start'},'manager'));
 const open=f.db.prepare('SELECT id FROM ra_staff_shifts WHERE user_id=? AND ended_at IS NULL').bind(f.users.manager.id).first();
 for(let n=0;n<101;n++)f.db.prepare('INSERT INTO ra_staff_shifts(user_id,started_at,ended_at) VALUES(?,?,?)').bind(f.users.mod.id,Date.now()-60000,Date.now()).run();
 const r=ok(await f.call('/api/mod/shifts',{user:'manager'}));assert.equal(r.items.length,100);assert.equal(r.items.some(s=>s.id===open.id),false);assert.equal(r.open_shift.id,open.id);
 assert.equal(ok(await f.call('/api/mod/shifts',{user:'editor'})).open_shift,null);
 ok(await f.post('/shifts',{action:'stop',note:'Closed through the separate open-shift control.'},'manager'));
 assert.equal(ok(await f.call('/api/mod/shifts',{user:'manager'})).open_shift,null);
});
