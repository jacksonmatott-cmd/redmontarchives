import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import {openDatabase} from './local-db.mjs';
import {migrations} from '../src/schema.generated.js';
import {hashPassword,digest} from '../src/security.js';
import {VERSION} from '../src/version.js';
const source=fileURLToPath(new URL('..',import.meta.url)),output=resolve(source,'.local/verified-upload');
const zip=resolve(process.argv[2]||resolve(source,'../Redmont-Archives-Cloudflare-Upload.zip'));
await rm(output,{recursive:true,force:true});await mkdir(output,{recursive:true});
const entries=unzipSync(await readFile(zip));
for(const [name,bytes]of Object.entries(entries)){assert.ok(/^[a-zA-Z0-9_.-]+$/.test(name),'Unexpected ZIP path: '+name);await writeFile(resolve(output,name),bytes);}
for(const name of ['index.html','_worker.js','app.js','hub.html','hub.js','hub.css','features-200.json','_routes.json','DEPLOY-CLOUDFLARE.cmd'])assert.ok(entries[name],'Missing ready-upload asset '+name);
const manifest=JSON.parse(Buffer.from(entries['runtime-manifest.json']).toString());assert.equal(manifest.version,VERSION);for(const f of manifest.files)assert.equal(createHash('sha256').update(entries[f.name]).digest('hex'),f.sha256,'Hash mismatch: '+f.name);
assert.equal(JSON.parse(Buffer.from(entries['features-200.json']).toString()).length,200);assert.doesNotMatch(Buffer.from(entries['index.html']).toString(),/^\s*```/);
const worker=(await import(pathToFileURL(resolve(output,'_worker.js')))).default;
const password='Synthetic-Package-Test-2026!',hash=await hashPassword(password);let requests=0,assertions=0;
for(const stage of ['legacy','2.6','3.0']){
 const db=openDatabase(':memory:',false);
 try{
  if(stage==='legacy')db.exec(migrations[0].statements.join(';')+';');
  else {db.exec('CREATE TABLE ra_schema_migrations(id TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');for(const m of migrations.filter(m=>m.id<(stage==='3.0'?'008-':'007-')))db.batch([...m.statements.map(s=>db.prepare(s)),db.prepare('INSERT INTO ra_schema_migrations(id,checksum) VALUES(?,?)').bind(m.id,m.checksum)]);}
  db.prepare("INSERT INTO users(id,username,password_hash) VALUES(17,'kaelzvx',?)").bind(hash).run();db.prepare("INSERT INTO users(id,username,password_hash) VALUES(18,'reader',?)").bind(hash).run();
  db.prepare("INSERT INTO organizations(id,name,slug,owner_user_id) VALUES(3,'Preserved Society','preserved',17)").run();
  db.prepare("INSERT INTO archive_records(id,title,category,content,author_user_id) VALUES(22,'Preserved evidence','Government','<p>Preserved content</p>',17)").run();
  db.prepare("INSERT INTO pages(id,organization_id,title,slug,content,status) VALUES(42,3,'Preserved page','about','<h2>Preserved formatting</h2>','published')").run();
  const env={DB:db,ASSETS:{async fetch(r){const name=new URL(r.url).pathname.slice(1);if(!entries[name])return new Response('Not found',{status:404});return new Response(entries[name],{headers:{'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'}[extname(name)]||'application/octet-stream'}});}}};
  async function call(path,{body,cookie,method=body?'POST':'GET'}={}){requests++;const r=await worker.fetch(new Request('https://package.test'+path,{method,headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.'+requests,...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})}),env,{});const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}return {status:r.status,data,headers:r.headers};}
  const ok=r=>{assert.equal(r.status,200,stage+': '+JSON.stringify(r.data));assertions++;return r.data;};
  ok(await call('/api/health'));assert.equal(db.prepare('SELECT password_hash FROM users WHERE id=17').first().password_hash,hash);assert.equal(db.prepare('SELECT owner_user_id FROM organizations WHERE id=3').first().owner_user_id,17);assertions+=2;
  const login=await call('/api/login',{body:{username:'kaelzvx',password}});ok(login);const cookie=login.headers.get('set-cookie').split(';')[0];
  const original=ok(await call('/api/documents/record/22',{cookie})).document;
  ok(await call('/api/documents/record/22',{method:'PUT',cookie,body:{...original,content:'<h2>Updated formatted record</h2><p><strong>Published text</strong></p>',status:'published'}}));
  assert.match(ok(await call('/api/documents/record/22')).document.content,/<h2>Updated formatted record<\/h2>/);assertions++;
  const page=ok(await call('/api/documents/page/42',{cookie})).document;
  ok(await call('/api/documents/page/42',{method:'PUT',cookie,body:{...page,title:'Updated page',content:'<p>Edited organization page.</p>',status:'published'}}));
  assert.match(ok(await call('/api/organization-page/preserved/about')).document.content,/Edited organization page/);assertions++;
  const note=ok(await call('/api/hub/items',{cookie,body:{kind:'note',title:'Packaged workspace note',data:{content:'Saved through exact bundled Worker'}}})).item;
  assert.equal(ok(await call('/api/hub/items/'+note.id,{cookie})).item.data.content,'Saved through exact bundled Worker');assertions++;
  ok(await call('/api/hub/records/record/22/metadata',{cookie,body:{version:0,data:{accession:'RA-22',language:'en'}}}));
  assert.equal(ok(await call('/api/hub/explore?language=en')).total,1);assertions++;
  db.prepare("INSERT INTO ra_org_roles(organization_id,user_id,role) VALUES(3,18,'editor')").run();
  const editorLogin=await call('/api/login',{body:{username:'reader',password}});ok(editorLogin);const editor=editorLogin.headers.get('set-cookie').split(';')[0];
  db.prepare('INSERT INTO ra_moderation_accounts(user_id,publishing_blocked) VALUES(18,1)').run();
  assert.equal((await call('/api/hub/records/page/42/metadata',{cookie:editor,body:{version:0,data:{language:'blocked'}}})).status,403);
  assert.equal((await call('/api/hub/records/page/42/relations',{cookie:editor,body:{target_kind:'record',target_id:22,type:'related'}})).status,403);assertions+=2;
  ok(await call('/api/hub/records/page/42/personal',{cookie:editor,body:{version:0,progress:'reading',note:'Private reading note'}}));
  db.prepare('UPDATE ra_moderation_accounts SET publishing_blocked=0 WHERE user_id=18').run();db.prepare('UPDATE ra_site_settings SET values_json=? WHERE id=1').bind(JSON.stringify({organizationWritesOpen:false})).run();
  assert.equal((await call('/api/hub/records/page/42/metadata',{cookie:editor,body:{version:0,data:{language:'paused'}}})).status,503);
  assert.equal((await call('/api/hub/records/page/42/relations',{cookie:editor,body:{target_kind:'record',target_id:22,type:'related'}})).status,503);assertions+=2;
  ok(await call('/api/hub/records/page/42/personal',{cookie:editor,body:{version:1,progress:'read',note:'Personal notes still work'}}));
  assert.equal((await call('/api/hub/items/'+note.id)).status,401);assert.equal((await call('/source/src/security.js')).status,404);assertions+=2;
  const hub=await call('/hub');ok(hub);assert.ok(hub.data.includes('hub.js?v='+VERSION));assert.doesNotMatch(hub.data,/__VERSION__|```/);assertions+=2;
  for(const asset of ['/hub.js','/hub.css','/features-200.json','/research','/research-host','/redmont-qwen-host.zip'])ok(await call(asset));
  assert.equal(ok(await call('/api/site')).siteName,'Redmont Project');assert.equal(ok(await call('/api/research/status')).paired,false);assertions+=2;
  assert.equal((await call('/hub',{method:'HEAD'})).data,'');assert.equal(db.prepare('SELECT count(*) AS n FROM ra_schema_migrations').first().n,migrations.length);assertions+=2;
 }finally{db.close();}
}
console.log(JSON.stringify({version:VERSION,zip,extracted_to:output,scenarios:['legacy automatic upgrade','2.6 automatic upgrade','3.0 automatic upgrade'],requests,assertions,manifest_verified:true,exact_bundled_worker:true},null,2));
