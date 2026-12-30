import {historicalAssistant} from './legacy-assistant-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../src/worker.js';
import {openDatabase} from '../tools/local-db.mjs';
import {createCodeWorkspaceSecret} from '../src/code-crypto.js';
import {hashPassword} from '../src/security.js';
import {codeSequence} from '../src/code-shortcut.js';
import {migrations} from '../src/schema.generated.js';
import {assistantNoticeVersion} from '../src/assistant-policy.js';

const password = 'Synthetic-Archive-Account-44!';
const ownerPassword = 'Synthetic-Developer-Console-55!';
const base = '/api/code-workspace/admin';
const adminPage = '/code-workspace/central/admin';

async function fixture(t, previous = false) {
  const db = openDatabase(':memory:', false);
  t.after(() => db.close());
  if (previous) {
    db.exec('CREATE TABLE ra_schema_migrations(id TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');
    for (const migration of migrations.filter(migration => migration.id < '004-')) {
      db.batch([...migration.statements.map(s => db.prepare(s)),
        db.prepare('INSERT INTO ra_schema_migrations(id,checksum) VALUES(?,?)').bind(migration.id, migration.checksum)]);
    }
    db.prepare('INSERT INTO users(id,username,password_hash) VALUES(?,?,?)').bind(70, 'alice', await hashPassword(password)).run();
    db.prepare('INSERT INTO ra_code_audit(action,occurred_at) VALUES(?,?)').bind('session.sign_in', Date.now()).run();
  }
  const env = {
    DB: db,
    REDMONT_CODE_WORKSPACE: await createCodeWorkspaceSecret(ownerPassword),
    ASSETS: {fetch: async () => new Response('<!doctype html><h1>Public archive</h1>')}
  };
  async function call(path, {method = 'GET', body, cookie, origin, ip = '192.0.2.16'} = {}) {
    const request = new Request('https://archives.test' + path.replace('/__historical',''), {
      method, headers: {'Content-Type': 'application/json', 'CF-Connecting-IP': ip,
        ...(cookie ? {Cookie: cookie} : {}), ...(origin ? {Origin: origin} : {})},
      ...(body === undefined ? {} : {body: JSON.stringify(body)})
    });
    const response = path.startsWith('/__historical/') ? await historicalAssistant(request,env) : await worker.fetch(request,env,{});
    const result = await response.text();
    return {status: response.status, headers: response.headers,
      value: response.headers.get('content-type')?.includes('application/json') ? JSON.parse(result) : result};
  }
  const readCookie = response => response.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/health')).status, 200);
  db.prepare('INSERT INTO users(username,password_hash) VALUES(?,?)').bind('kaelzvx', await hashPassword(password)).run();
  const login = username => call('/api/login', {method: 'POST', body: {username, password}});
  const register = username => call('/api/register', {method: 'POST', body: {username, password}});
  const alice = await (previous ? login('alice') : register('alice'));
  const bob = await register('bob');
  const entry = await call('/api/code-workspace/entry', {method: 'POST', body: {keys: codeSequence}});
  const loginOwner = await call('/api/code-workspace/login', {
    method: 'POST', cookie: readCookie(entry), body: {username: 'kaelzvx', password: ownerPassword}
  });
  assert.equal(loginOwner.status, 200);
  const session = readCookie(loginOwner);
  const owner = (path, options = {}) => call(base + path, {cookie: session, ...options});
  const act = (action, id, version) => owner('/action', {method: 'POST', body: {action, id, version}});
  const cookie = username => readCookie(username === 'alice' ? alice : bob);
  const ask = (username, question, path = '/api/ask', extra = {}) =>
    call('/__historical'+path, {method: 'POST', cookie: username ? cookie(username) : undefined, body: {question, noticeVersion: assistantNoticeVersion, ...extra}});
  return {db, env, call, readCookie, session, cookie, ask, act, owner, login, alice: alice.value.user, bob: bob.value.user};
}

test('historical prompt logs are encrypted, attributable, owner-only, and visible or deletable by their own authors', async t => {
  const f = await fixture(t);
  const query = 'Who signed <img src=x onerror=alert(1)>?';
  assert.equal((await f.ask(null, 'Anonymous question')).status, 401);
  assert.equal((await f.ask('alice', 'x')).status, 400);
  assert.equal((await f.ask('alice', query, '/api/ask', {noticeVersion: undefined})).status, 409);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM ra_assistant_prompts').first().n, 0);
  const org = await f.call('/api/organizations', {
    method: 'POST', cookie: f.cookie('alice'), body: {name: 'Test Society'}
  });
  assert.equal(org.status, 201);
  assert.equal((await f.ask('alice', query, '/api/organization-ai', {organization: 'test-society'})).status, 200);
  assert.equal((await f.ask('bob', 'Bob’s private question')).status, 200);
  const prompts = (await f.owner('/prompts?username=ALICE&result=archive-excerpts')).value.prompts;
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].user_id, f.alice.id);
  assert.equal(prompts[0].organization, 'Test Society');
  const id = prompts[0].id;
  assert.doesNotMatch(JSON.stringify(f.db.prepare('SELECT * FROM ra_assistant_prompts').all().results), /Who signed|Bob’s private/);
  assert.doesNotMatch(JSON.stringify(prompts), /ciphertext|Who signed/);
  assert.equal((await f.call(adminPage)).status, 404);
  assert.equal((await f.call(adminPage + '/app.js')).status, 404);
  const html = await f.call(adminPage, {cookie: f.session});
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('cache-control'), 'no-store');
  assert.match(html.value, /Archive Administration/);
  const archiveOwner = f.readCookie(await f.login('kaelzvx'));
  assert.equal((await f.call(base + '/prompts/' + id, {cookie: archiveOwner})).status, 401);
  assert.equal((await f.call(base + '/prompts/' + id, {cookie: f.cookie('bob')})).status, 401);
  const read = await f.owner('/prompts/' + id);
  assert.equal(read.value.question, query);
  assert.equal(read.headers.get('cache-control'), 'no-store');
  assert.equal((await f.owner('/audit')).value.items[0].action, 'admin.view-prompt');
  const ownHistory = await f.call('/api/ai-history?user=' + f.alice.id, {cookie: f.cookie('bob')});
  assert.equal(ownHistory.value.prompts.length, 1);
  assert.equal(ownHistory.value.prompts[0].user_id, f.bob.id);
  const history = '/api/ai-history/' + id;
  assert.equal((await f.call(history, {cookie: f.cookie('alice')})).value.question, query);
  assert.equal((await f.call(history, {cookie: f.cookie('bob')})).status, 404);
  assert.equal((await f.call(history, {method: 'DELETE', body: {}, cookie: f.cookie('bob')})).value.deleted, 0);
  assert.equal((await f.call(history, {method: 'DELETE', body: {}, cookie: f.cookie('alice'), origin: 'https://other.test'})).status, 403);
  assert.equal((await f.call(history, {method: 'DELETE', body: {}, cookie: f.cookie('alice')})).value.deleted, 1);
  assert.equal((await f.owner('/prompts/' + id)).status, 404);
  assert.equal((await f.call('/api/ai-history', {method: 'DELETE', body: {}, cookie: f.cookie('bob')})).value.deleted, 1);
});

test('an existing 2.3 database upgrades in place and prompt pagination covers every retained entry', async t => {
  const f = await fixture(t, true);
  assert.equal(f.alice.id, 70);
  assert.equal((await f.owner('/audit')).value.items.length, 2);
  assert.equal((await f.owner('/accounts?q=ali')).value.items[0].username, 'alice');
  const timestamp = Date.now();
  for (let i = 0; i < 27; i++) {
    f.db.prepare('INSERT INTO ra_assistant_prompts(id,user_id,ciphertext,submitted_at) VALUES(?,?,?,?)')
      .bind(crypto.randomUUID(), f.alice.id, 'Synthetic pagination row', timestamp).run();
  }
  const first = (await f.owner('/prompts')).value;
  const second = (await f.owner('/prompts?before=' + first.next)).value;
  assert.equal(first.prompts.length, 25);
  assert.equal(second.prompts.length, 2);
  assert.equal(second.next, null);
  assert.equal(new Set([...first.prompts, ...second.prompts].map(row => row.id)).size, 27);
  assert.equal((await f.owner('/prompts?before=invalid')).status, 400);
  const id = first.prompts[0].id;
  f.db.prepare('UPDATE ra_assistant_prompts SET submitted_at=? WHERE id=?').bind(timestamp - 31 * 86_400_000, id).run();
  assert.equal((await f.owner('/prompts/' + id)).status, 404);
  assert.equal((await f.owner('/overview')).value.expired, 1);
  assert.equal((await f.act('delete-expired-prompts')).value.affected, 1);
  assert.equal((await f.act('delete-prompt', first.prompts[1].id)).value.affected, 1);
  assert.equal((await f.act('clear-account-prompts', f.alice.id)).value.affected, 25);
  assert.equal((await f.owner('/overview')).value.prompts, 0);
});

test('account and assistant controls enforce independent, reversible permissions', async t => {
  const f = await fixture(t);
  const id = f.alice.id;
  const question = 'Who attended the meeting?';
  assert.equal((await f.owner('/action', {method: 'POST', origin: 'https://other.test', body: {action: 'pause-assistant'}})).status, 403);
  assert.equal((await f.act(['suspend-account'], id)).status, 400);
  assert.equal((await f.act('block-assistant', id)).status, 200);
  assert.equal((await f.ask('alice', question)).status, 403);
  assert.equal((await f.call('/api/me', {cookie: f.cookie('alice')})).value.authenticated, true);
  assert.equal((await f.act('allow-assistant', id)).status, 200);
  assert.equal((await f.ask('alice', question)).status, 200);
  assert.equal((await f.act('pause-assistant')).status, 200);
  assert.equal((await f.ask('bob', question)).status, 503);
  assert.equal((await f.call('/api/search?q=meeting')).status, 200);
  assert.equal((await f.act('resume-assistant')).status, 200);
  f.env.GROQ_API_KEY = 'Synthetic-unused-provider-key';
  assert.equal((await f.act('use-archive-excerpts')).status, 200);
  assert.equal((await f.call('/api/ai-access', {cookie: f.cookie('bob')})).value.mode, 'archive-excerpts');
  assert.equal((await f.act('enable-provider')).status, 200);
  assert.equal((await f.call('/api/ai-access', {cookie: f.cookie('bob')})).value.mode, 'ai');
  assert.equal((await f.act('revoke-sessions', id)).value.affected, 1);
  assert.equal((await f.ask('alice', question)).status, 401);
  const renewed = f.readCookie(await f.login('alice'));
  assert.equal((await f.act('suspend-account', id)).status, 200);
  assert.equal((await f.call('/api/me', {cookie: renewed})).value.authenticated, false);
  assert.equal((await f.login('alice')).status, 403);
  assert.equal((await f.act('restore-account', id)).status, 200);
  assert.equal((await f.login('alice')).status, 200);
  const publicOwner = (await f.login('kaelzvx')).value.user;
  assert.equal((await f.act('suspend-account', publicOwner.id)).status, 403);
});

test('correction and publication actions preserve archive history and require a current record revision', async t => {
  const f = await fixture(t);
  const owner = f.readCookie(await f.login('kaelzvx'));
  const created = await f.call('/api/documents', {method: 'POST', cookie: owner, body: {
    kind: 'record', title: 'Draft minutes', content: '<p>Meeting minutes.</p>', category: 'Government', status: 'draft'
  }});
  assert.equal(created.status, 201);
  const id = created.value.document.id;
  assert.equal((await f.owner('/records?status=draft')).value.items[0].id, id);
  assert.equal((await f.owner('/records/' + id)).value.text, 'Meeting minutes.');
  assert.equal((await f.act('publish-record', id, 1)).status, 200);
  assert.equal((await f.call('/api/documents/record/' + id)).value.document.status, 'published');
  const report = await f.call('/api/documents/record/' + id + '/report', {method: 'POST', cookie: f.cookie('bob'),
    body: {message: 'Could you verify the wording in these minutes?'}});
  assert.equal(report.status, 201);
  assert.equal((await f.act('resolve-correction', report.value.id)).status, 200);
  assert.equal((await f.owner('/corrections?status=resolved')).value.items[0].username, 'bob');
  assert.equal((await f.act('reopen-correction', report.value.id)).status, 200);
  assert.equal((await f.owner('/corrections?status=open')).value.items.length, 1);
  assert.equal((await f.act('unpublish-record', id, 1)).status, 409);
  assert.equal((await f.act('unpublish-record', id, 2)).status, 200);
  assert.equal((await f.call('/api/documents/record/' + id)).status, 404);
  assert.equal((await f.act('trash-record', id, 3)).status, 200);
  assert.equal((await f.act('restore-record', id, 4)).status, 200);
  assert.equal((await f.owner('/records?status=draft')).value.items[0].version, 5);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM ra_revisions WHERE document_id=?').bind(id).first().n, 5);
  assert.equal((await f.owner('/audit')).value.items[0].action, 'admin.restore-record');
});
