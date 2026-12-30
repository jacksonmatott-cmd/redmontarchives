import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../tools/local-db.mjs';
import {ensureDatabase} from '../src/schema.js';
import {migrations} from '../src/schema.generated.js';
import {digest} from '../src/security.js';
import {saveDocument} from '../src/documents.js';
import {websiteResults} from '../src/research.js';
import worker from '../src/worker.js';

async function fixture(t){
 const db=openDatabase(':memory:',false);await ensureDatabase(db);t.after(()=>db.close());
 for(const name of ['kaelzvx','orgowner','reader','editor','other'])db.prepare('INSERT INTO users(username,password_hash) VALUES(?,?)').bind(name,'unchanged-legacy-account-hash').run();
 const users=Object.fromEntries(db.prepare('SELECT id,username FROM users').all().results.map(u=>[u.username,u]));let ip=0;
 const env={DB:db,ASSETS:{fetch:r=>new Response('<!doctype html>'+new URL(r.url).pathname,{headers:{'Content-Type':'text/html'}})}};
 async function call(path,{as='reader',body,method=body===undefined?'GET':'POST',token,origin,session='primary'}={}){
  const headers={'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.'+(++ip%250)};
  if(as){const raw='test-project-'+as+'-'+session;db.prepare('INSERT OR IGNORE INTO sessions(user_id,session_token_hash,expires_at) VALUES(?,?,?)').bind(users[as].id,await digest(raw),'2099-01-01T00:00:00Z').run();headers.Cookie='redmont_session='+raw;}
  if(token)headers.Authorization='Bearer '+token;if(origin)headers.Origin=origin;
  const r=await worker.fetch(new Request('https://redmont.test'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),env,{});
  const raw=await r.text();let data;try{data=JSON.parse(raw);}catch{data=raw;}return {status:r.status,data,headers:r.headers};
 }
 async function pair(){const token=ok(await call('/api/research/pair',{as:'kaelzvx',body:{}})).token;ok(await call('/api/research/host/heartbeat',{as:null,token,body:{}}));return token;}
 async function org(){const o=ok(await call('/api/organizations',{as:'orgowner',body:{name:'PrivateStudio',slug:'private-studio',is_private:true,password:'Entry-password-123!'}}),201).organization;db.prepare("INSERT INTO ra_org_roles(organization_id,user_id,role) VALUES(?,?,'editor')").bind(o.id,users.editor.id).run();return o;}
 return {db,env,users,call,pair,org};
}
function ok(r,status=200){assert.equal(r.status,status,JSON.stringify(r.data));return r.data;}
const prompt={prompt:'Find primary audience research for independent creators',consent:true};
test('the previous release upgrades once and preserves account hashes, settings and organization ownership',async t=>{
 const db=openDatabase(':memory:',false);t.after(()=>db.close());db.exec('CREATE TABLE ra_schema_migrations(id TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');
 for(const m of migrations.filter(m=>m.id<'008-'))db.batch([...m.statements.map(s=>db.prepare(s)),db.prepare('INSERT INTO ra_schema_migrations(id,checksum) VALUES(?,?)').bind(m.id,m.checksum)]);
 db.prepare("INSERT INTO users(id,username,password_hash) VALUES(7,'olderuser','legacy-exact-hash')").run();db.prepare("INSERT INTO organizations(id,name,slug,owner_user_id) VALUES(22,'Older','older',7)").run();
 db.prepare('UPDATE ra_site_settings SET values_json=? WHERE id=1').bind(JSON.stringify({accent:'emerald',organizationsOpen:false})).run();
 await Promise.all([ensureDatabase(db),ensureDatabase(db)]);assert.equal(db.prepare('SELECT password_hash FROM users WHERE id=7').first().password_hash,'legacy-exact-hash');assert.equal(db.prepare('SELECT owner_user_id FROM organizations WHERE id=22').first().owner_user_id,7);
 let settings=JSON.parse(db.prepare('SELECT values_json FROM ra_site_settings').first().values_json);assert.equal(settings.siteName,'Redmont Project');assert.match(settings.heroHeading,/data\.\nOne/);assert.equal(settings.accent,'emerald');assert.equal(settings.organizationsOpen,false);
 db.prepare(`UPDATE ra_site_settings SET values_json=json_set(values_json,'$.heroIntro','Owner customization') WHERE id=1`).run();await ensureDatabase(db);settings=JSON.parse(db.prepare('SELECT values_json FROM ra_site_settings').first().values_json);assert.equal(settings.heroIntro,'Owner customization');assert.equal(db.prepare('SELECT count(*) AS n FROM ra_schema_migrations').first().n,migrations.length);
});
test('private organizations require passwords and are absent from all public discovery surfaces',async t=>{
 const f=await fixture(t);ok(await f.call('/api/organizations',{as:'orgowner',body:{name:'Missing password',is_private:true}}),400);const org=await f.org();
 const p=await saveDocument(f.db,f.users.orgowner,'page',{organization_id:org.id,title:'PrivateStudio secret page',slug:'secret',content:'<p>PrivateStudio confidential campaign research.</p>',status:'published'});
 for(const path of ['/api/organizations','/api/hub/organizations','/api/hub/explore?q=PrivateStudio','/api/search?q=PrivateStudio','/sitemap.xml','/feed.xml']){
  const r=ok(await f.call(path,{as:null}));const visible=typeof r==='object'?Object.fromEntries(Object.entries(r).filter(([key])=>key!=='query')):r;assert.doesNotMatch(JSON.stringify(visible),/PrivateStudio|private-studio|confidential/,'Private data leaked at '+path);
 }
 assert.equal(ok(await f.call('/api/stats',{as:null})).organizations,0);assert.equal(ok(await f.call('/api/stats',{as:null})).pages,0);
 for(const path of ['/api/organizations/private-studio','/api/organizations/id/'+org.id+'/pages','/api/organization-page/private-studio/secret','/api/documents/page/'+p.id,'/api/documents/page/'+p.id+'/details','/api/hub/organizations/'+org.id,'/api/hub/organizations/'+org.id+'/posts'])ok(await f.call(path,{as:null}),423);
 const mine=ok(await f.call('/api/organizations?mine=1',{as:'orgowner'}));assert.equal(mine.organizations[0].is_private,1);assert.doesNotMatch(JSON.stringify(mine),/password_hash|Entry-password/);
 ok(await f.call('/api/organizations/private-studio',{as:'orgowner'}));ok(await f.call('/api/organizations/private-studio',{as:'kaelzvx'}));
 const privacy=ok(await f.call('/api/organizations/id/'+org.id+'/privacy',{as:'orgowner'}));assert.equal(privacy.password_set,true);assert.doesNotMatch(JSON.stringify(privacy),/pbkdf2/);
});
test('entry is session-bound, does not grant editing, and changes revoke previous password access',async t=>{
 const f=await fixture(t),org=await f.org(),base='/api/organizations/id/'+org.id;
 ok(await f.call(base+'/unlock',{as:null,body:{password:'Entry-password-123!'}}),401);ok(await f.call(base+'/unlock',{body:{password:'wrong'}}),403);
 ok(await f.call(base+'/unlock',{body:{password:'Entry-password-123!'}}));ok(await f.call(base));ok(await f.call(base,{session:'another'}),423);
 ok(await f.call(base+'/pages',{body:{title:'Unauthorized draft',slug:'new',content:'<p>hello</p>'}}),403);
 const privacy=ok(await f.call(base+'/privacy',{as:'orgowner'}));ok(await f.call(base+'/privacy',{as:'editor',body:{...privacy,is_private:false}}),403);
 ok(await f.call(base+'/privacy',{as:'orgowner',body:{revision:privacy.revision,is_private:true,password:'Replacement-password-456!'}}));ok(await f.call(base),423);
 ok(await f.call(base+'/unlock',{body:{password:'Entry-password-123!'}}),403);ok(await f.call(base+'/unlock',{body:{password:'Replacement-password-456!'}}));
 f.db.prepare('UPDATE ra_org_entry SET expires_at=0').run();ok(await f.call(base),423);
 ok(await f.call(base+'/privacy',{as:'orgowner',body:{revision:privacy.revision,is_private:false}}),409);
 ok(await f.call(base+'/privacy',{as:'orgowner',body:{revision:privacy.revision+1,is_private:false}}));ok(await f.call(base,{as:null}));assert.equal(ok(await f.call('/api/organizations',{as:null})).organizations.length,1);
});
test('research pairing is owner-only, scoped, revocable, and offline requests fail honestly',async t=>{
 const f=await fixture(t);ok(await f.call('/api/research/jobs',{as:null,body:prompt}),401);ok(await f.call('/api/research/jobs',{body:prompt}),503);ok(await f.call('/api/research/pair',{body:{}}),403);
 const token=ok(await f.call('/api/research/pair',{as:'kaelzvx',body:{}})).token;assert.equal(token.length,43);ok(await f.call('/api/research/jobs',{body:prompt}),503);
 ok(await f.call('/api/research/host/claim',{as:null,token:'x'.repeat(43),body:{}}),401);ok(await f.call('/api/research/host/heartbeat',{as:null,token,body:{}}));
 ok(await f.call('/api/research/settings',{as:null,token}),401);ok(await f.call('/api/organizations',{as:null,token,body:{name:'Unauthorized host org'}}),401);
 const stored=f.db.prepare('SELECT token_hash FROM ra_research_host').first().token_hash;assert.notEqual(stored,token);assert.doesNotMatch(JSON.stringify(ok(await f.call('/api/research/status'))),new RegExp(token));
 ok(await f.call('/api/research/revoke',{as:'kaelzvx',body:{}}));ok(await f.call('/api/research/host/heartbeat',{as:null,token,body:{}}),401);
});
test('the queue returns only validated websites/scores, enforces owner limits and hides other accounts',async t=>{
 const f=await fixture(t),token=await f.pair();let settings=ok(await f.call('/api/research/settings',{as:'kaelzvx'}));ok(await f.call('/api/research/settings',{as:'kaelzvx',body:{...settings,max_websites:2}}));
 ok(await f.call('/api/research/jobs',{body:{...prompt,consent:false}}),400);const job=ok(await f.call('/api/research/jobs',{body:prompt}),202).job;assert.equal(job.max_websites,2);ok(await f.call('/api/research/jobs/'+job.id,{as:'other'}),404);
 const claimed=ok(await f.call('/api/research/host/claim',{as:null,token,body:{}})).job;assert.equal(claimed.id,job.id);
 const upload={id:job.id,lease:claimed.lease,websites:[{url:'https://example.org/one',credibility:8,answer:'Unwanted prose'}]};ok(await f.call('/api/research/host/complete',{as:null,token,body:upload}),400);
 upload.websites=[{url:'javascript:alert(1)',credibility:9}];ok(await f.call('/api/research/host/complete',{as:null,token,body:upload}),400);
 upload.websites=[{url:'https://example.org/one',credibility:7},{url:'https://example.org/two',credibility:9},{url:'https://example.org/three',credibility:5}];
 ok(await f.call('/api/research/host/complete',{as:null,token,body:upload}));const result=ok(await f.call('/api/research/jobs/'+job.id)).job;assert.equal(result.status,'completed');assert.equal(result.websites.length,2);assert.deepEqual(Object.keys(result.websites[0]),['url','credibility']);assert.equal(result.websites[0].credibility,9);
 ok(await f.call('/api/research/host/complete',{as:null,token,body:upload}),409);assert.equal(ok(await f.call('/api/research/jobs',{as:'other'})).jobs.length,0);
 ok(await f.call('/api/research/jobs/'+job.id,{body:{},method:'DELETE'}));ok(await f.call('/api/research/jobs/'+job.id),404);
});
test('atomic claims, expiring leases, token rotation and deletion reject stale result uploads',async t=>{
 const f=await fixture(t),token=await f.pair(),id=ok(await f.call('/api/research/jobs',{body:prompt}),202).job.id;
 const claims=await Promise.all([1,2].map(()=>f.call('/api/research/host/claim',{as:null,token,body:{}})));const active=claims.map(r=>ok(r).job).filter(Boolean);assert.equal(active.length,1);
 f.db.prepare('UPDATE ra_research_jobs SET lease_until=1 WHERE id=?').bind(id).run();const replacement=ok(await f.call('/api/research/host/claim',{as:null,token,body:{}})).job;assert.notEqual(replacement.lease,active[0].lease);
 ok(await f.call('/api/research/host/complete',{as:null,token,body:{id,lease:active[0].lease,websites:[]}}),409);
 ok(await f.call('/api/research/host/heartbeat',{as:null,token,body:{id,lease:replacement.lease}}));
 const rotated=await f.pair();ok(await f.call('/api/research/host/complete',{as:null,token,body:{id,lease:replacement.lease,websites:[]}}),401);
 const fresh=ok(await f.call('/api/research/host/claim',{as:null,token:rotated,body:{}})).job;assert.equal(fresh.id,id);ok(await f.call('/api/research/jobs/'+id,{body:{},method:'DELETE'}));ok(await f.call('/api/research/host/complete',{as:null,token:rotated,body:{id,lease:fresh.lease,websites:[]}}),404);
});
test('queue bounds, consent, existing assistant controls and prompt expiry are enforced',async t=>{
 const f=await fixture(t);await f.pair();
 f.db.prepare('INSERT INTO ra_account_controls(user_id,assistant_blocked) VALUES(?,1)').bind(f.users.reader.id).run();ok(await f.call('/api/research/jobs',{body:prompt}),403);f.db.prepare('UPDATE ra_account_controls SET assistant_blocked=0').run();
 f.db.prepare('UPDATE ra_assistant_settings SET paused=1').run();ok(await f.call('/api/research/jobs',{body:prompt}),503);f.db.prepare('UPDATE ra_assistant_settings SET paused=0').run();
 for(let i=0;i<3;i++)ok(await f.call('/api/research/jobs',{as:'other',body:prompt}),202);ok(await f.call('/api/research/jobs',{as:'other',body:prompt}),429);
 f.db.prepare('UPDATE ra_research_jobs SET expires_at=1').run();assert.equal(ok(await f.call('/api/research/jobs',{as:'other'})).jobs.length,0);
 ok(await f.call('/api/research/jobs',{body:prompt,origin:'https://foreign.test'}),403);
});
test('old prose generation routes are retired while historical history and admin routes remain',async t=>{
 const f=await fixture(t);ok(await f.call('/api/ask',{body:{question:'Old request'}}),410);ok(await f.call('/api/organization-ai',{body:{}}),410);ok(await f.call('/api/hub/ai/threads/'+crypto.randomUUID()+'/ask',{body:{}}),410);
 assert.equal(ok(await f.call('/api/ai-history')).prompts.length,0);for(const path of ['/research','/research-host','/moderation'])assert.equal((await f.call(path)).status,200);
});
test('strict result validation rejects prose, non-integer scores, credentials and unsafe URLs',()=>{
 for(const r of [[{url:'https://site.org',credibility:11}],[{url:'https://site.org',credibility:2.5}],[{url:'https://site.org',credibility:true}],[{url:'https://site.org',credibility:8,summary:'Prose'}],[{url:'http://127.0.0.1/',credibility:5}],[{url:'https://localhost.local/',credibility:5}],[{url:'https://user:password@site.org/',credibility:5}]])assert.throws(()=>websiteResults(r));
 assert.deepEqual(websiteResults([{url:'https://site.org#first',credibility:8},{url:'https://site.org#second',credibility:8}]),[{url:'https://site.org/',credibility:8}]);
});
