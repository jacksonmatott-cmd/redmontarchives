import assert from 'node:assert/strict';
import test from 'node:test';
import {openDatabase} from '../tools/local-db.mjs';
import {digest, hashPassword, token} from '../src/security.js';
import {createCodeWorkspaceSecret} from '../src/code-crypto.js';
import {codeSequence, watchCodeShortcut} from '../src/code-shortcut.js';
import {runRedmont} from '../src/redmont-script.js';
import worker from '../src/worker.js';

const api = '/api/code-workspace';
const ui = '/code-workspace';
const password = 'Workspace-test-only-1!';
const saveBody = (path, text, baseVersion = 0) => ({
  path, content: Buffer.from(text).toString('base64'), baseVersion, message: 'A private revision message'
});

async function fixture(t, {singleSecret = false} = {}) {
  const db = openDatabase(':memory:', false);
  t.after(() => db.close());
  const runnerToken = token();
  const credentials = singleSecret
    ? {REDMONT_CODE_WORKSPACE: await createCodeWorkspaceSecret(password)}
    : {REDMONT_CODE_KEY: '33'.repeat(32), REDMONT_CODE_PASSWORD_HASH: await hashPassword(password)};
  const env = {
    DB: db, ...credentials,
    ...(!singleSecret ? {REDMONT_CODE_RUNNER_HASH: await digest(runnerToken)} : {}),
    ASSETS: {fetch: () => new Response('<!doctype html><h1>Redmont Archives</h1>')}
  };
  let entry, session;
  async function call(path, method = 'GET', body, headers = {}, override = env) {
    const response = await worker.fetch(new Request('https://archives.test' + path, {
      method, headers: {'Content-Type': 'application/json', ...headers},
      ...(body === undefined ? {} : {body: JSON.stringify(body)})
    }), override, {});
    const text = await response.text();
    return {
      status: response.status, headers: response.headers,
      data: response.headers.get('content-type')?.includes('application/json') && text ? JSON.parse(text) : text
    };
  }
  const cookie = result => result.headers.get('set-cookie').split(';')[0];
  async function unlock() {
    const response = await call(api + '/entry', 'POST', {keys: codeSequence});
    assert.equal(response.status, 200);
    entry = cookie(response);
    assert.equal(response.data.open, ui + '/sign-in');
    return response;
  }
  async function login() {
    await unlock();
    const response = await call(api + '/login', 'POST', {username: 'kaelzvx', password}, {Cookie: entry});
    assert.equal(response.status, 200);
    session = cookie(response);
    return response;
  }
  const owner = (suffix, method = 'GET', body, headers) => call(api + suffix, method, body, {Cookie: session, ...headers});
  const agent = (body, raw = runnerToken) => call(api + '/runner', 'POST', body, {Authorization: 'Bearer ' + raw});
  return {db, env, runnerToken, call, unlock, login, owner, agent, session: () => session, entry: () => entry};
}

test('the numpad sequence requires exact keys within 30 seconds outside text input', () => {
  const listeners = new Map();
  const target = {addEventListener: (name, listener) => listeners.set(name, listener)};
  let time = 1000;
  let opens = 0;
  watchCodeShortcut(() => opens++, target, () => time);
  const key = (code, extra) => listeners.get('keydown')({code, ...extra});
  const play = keys => keys.forEach(code => key(code));
  play(codeSequence.map(code => code.replace('Numpad', 'Digit')));
  play(['Numpad0', 'Numpad1', 'KeyX', ...codeSequence.slice(2)]);
  key('Numpad0');
  time += 30_001;
  play(codeSequence.slice(1));
  key('Numpad0');
  key('Numpad1', {target: {closest: () => true}});
  play(codeSequence.slice(2));
  assert.equal(opens, 0);
  key('Numpad0');
  key('Numpad0', {repeat: true});
  time += 30_000;
  play(codeSequence.slice(1));
  assert.equal(opens, 1);
});

test('the archive stays public and the protected assets require the independent owner session', async t => {
  const f = await fixture(t);
  for (const path of [ui, ui + '/sign-in', ui + '/app.js', ui + '/runtime.js', '/dist/_worker.js', '/_worker.js']) {
    assert.equal((await f.call(path)).status, 404);
  }
  assert.doesNotMatch((await f.call('/')).data, /Code workspace/);
  assert.equal((await f.call(api + '/entry', 'POST', {keys: ['Numpad0']})).status, 404);
  assert.equal((await f.call(api + '/entry', 'POST', {keys: codeSequence}, {Origin: 'https://unrelated.test'})).status, 403);
  assert.equal((await f.call(api + '/login', 'POST', {username: 'kaelzvx', password})).status, 401);
  await f.unlock();
  assert.equal((await f.call(ui + '/sign-in', 'GET', undefined, {Cookie: f.entry()})).status, 200);
  assert.equal((await f.call(api + '/login', 'POST', {username: 'somebody', password}, {Cookie: f.entry()})).status, 401);
  assert.equal((await f.call(api + '/login', 'POST', {username: 'kaelzvx', password: 'incorrect'}, {Cookie: f.entry()})).status, 401);
  assert.equal((await f.call(api + '/projects', 'GET', undefined, {Cookie: f.entry()})).status, 401);
  const login = await f.login();
  assert.match(login.headers.get('set-cookie'), /^__Host-redmont_code_session=.+HttpOnly; SameSite=Strict;.+Secure/);
  const workspace = await f.call(ui, 'GET', undefined, {Cookie: f.session()});
  assert.match(workspace.data, /Code workspace/);
  assert.equal(workspace.headers.get('cache-control'), 'no-store');
  assert.equal(workspace.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await f.owner('/projects')).status, 200);
  assert.equal((await f.owner('/logout', 'POST', {})).status, 200);
  assert.equal((await f.owner('/projects')).status, 401);
  assert.deepEqual(f.db.prepare('SELECT action FROM ra_code_audit ORDER BY id').all().results.map(row => row.action),
    ['session.sign_in', 'session.sign_out']);
});

test('ArcLink Developer Central gates its three options and isolates only the HOMM3 frame',async t=>{
  const f=await fixture(t,{singleSecret:true});
  const hub=ui+'/central';
  for(const path of [hub,hub+'/homm3',hub+'/liteos',hub+'/session.js']){
    assert.equal((await f.call(path)).status,404);
  }
  await f.login();
  const headers={Cookie:f.session()};
  const menu=await f.call(hub,'GET',undefined,headers);
  assert.equal(menu.status,200);
  assert.match(menu.data,/ArcLink <span>Developer Central<\/span>/);
  for(const name of ['Repositories','HOMM3 Cloudflare','LiteOS'])assert.match(menu.data,new RegExp(name));
  assert.equal(menu.headers.get('cache-control'),'no-store');
  const game=await f.call(hub+'/homm3','GET',undefined,headers);
  assert.equal(game.headers.get('cross-origin-opener-policy'),'same-origin');
  assert.equal(game.headers.get('cross-origin-embedder-policy'),'require-corp');
  assert.match(game.headers.get('permissions-policy'),/cross-origin-isolated=\(self "https:\/\/homm3cf\.jacksonmatott\.workers\.dev"\)/);
  assert.match(game.data,/homm3cf\.jacksonmatott\.workers\.dev\/arclink-embed/);
  const desktop=await f.call(hub+'/liteos','GET',undefined,headers);
  assert.equal(desktop.headers.get('cross-origin-embedder-policy'),null);
  assert.match(desktop.headers.get('content-security-policy'),/frame-src https:\/\/liteos\.jacksonmatott\.workers\.dev/);
  assert.match(desktop.data,/liteos\.jacksonmatott\.workers\.dev\/arclink-embed/);
});

test('one production secret unlocks owner login and encrypted repository storage', async t => {
  const f = await fixture(t, {singleSecret: true});
  assert.equal(f.env.REDMONT_CODE_KEY, undefined);
  assert.equal(f.env.REDMONT_CODE_PASSWORD_HASH, undefined);
  assert.equal(f.env.REDMONT_CODE_WORKSPACE.includes(password), false);

  const invalid = await f.call(api + '/entry', 'POST', {keys: codeSequence}, {},
    {...f.env, REDMONT_CODE_WORKSPACE: '{"key":"incomplete"}'});
  assert.equal(invalid.status, 503);
  assert.match(invalid.data.error, /REDMONT_CODE_WORKSPACE/);

  await f.login();
  const created = await f.owner('/projects', 'POST', {name: 'Single-secret-repository'});
  assert.equal(created.status, 201);
  const stored = f.db.prepare('SELECT label FROM ra_code_projects').first();
  assert.doesNotMatch(stored.label, /Single-secret-repository/);
  const projects = await f.owner('/projects');
  assert.equal(projects.data.projects[0].name, 'Single-secret-repository');
});

test('repositories and file revisions persist encrypted, preserve binary data and reject stale saves', async t => {
  const f = await fixture(t);
  await f.login();
  const created = await f.owner('/projects', 'POST', {name: 'Secret-project', description: 'A private description'});
  assert.equal(created.status, 201);
  assert.equal((await f.owner('/projects', 'POST', {name: 'secret-project'})).status, 409);
  const repo = '/projects/' + created.data.project.id;
  assert.equal((await f.owner(repo + '/files', 'POST', saveBody('../jump.py', 'oops'))).status, 400);
  assert.equal((await f.owner(repo + '/files', 'POST', saveBody('src/main.py', 'this source is private'))).status, 201);
  assert.equal((await f.owner(repo + '/files', 'POST', saveBody('src', 'conflict'))).status, 409);
  const file = (await f.owner(repo)).data.project.files[0];
  assert.deepEqual((await f.owner(repo + '/files/' + file.id)).data.file.content,
    Buffer.from('this source is private').toString('base64'));
  const contested = await Promise.all([
    f.owner(repo + '/files', 'POST', saveBody('src/main.py', 'version two', 1)),
    f.owner(repo + '/files', 'POST', saveBody('src/main.py', 'other version two', 1))
  ]);
  assert.deepEqual(contested.map(response => response.status).sort(), [200, 409]);
  assert.equal((await f.owner(repo + '/files/' + file.id + '/history')).data.revisions.length, 2);
  assert.equal((await f.owner(repo + '/files/' + file.id + '?version=1')).data.file.version, 1);

  const bytes = Buffer.from([255, 0, 131, 255]);
  const binary = await f.owner(repo + '/files', 'POST', saveBody('private.bin', bytes));
  assert.equal((await f.owner(repo + '/files/' + binary.data.file.id)).data.file.content, bytes.toString('base64'));
  const rows = JSON.stringify({
    projects: f.db.prepare('SELECT * FROM ra_code_projects').all().results,
    revisions: f.db.prepare('SELECT * FROM ra_code_revisions').all().results
  });
  assert.doesNotMatch(rows, /Secret-project|private description|src\/main\.py|private revision message|private\.bin|this source is private/);
  const rotated = {...f.env, REDMONT_CODE_PASSWORD_HASH: await hashPassword('Replacement-owner-password')};
  assert.equal((await f.call(api + '/projects', 'GET', undefined, {Cookie: f.session()}, rotated)).status, 401);
  assert.equal((await f.owner(repo + '/files/' + file.id, 'DELETE', {version: 1})).status, 409);
  assert.equal((await f.owner(repo + '/files/' + file.id, 'DELETE', {version: 2})).status, 200);
  const current = (await f.owner(repo)).data.project;
  assert.equal((await f.owner(repo, 'DELETE', {version: current.version})).status, 200);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM ra_code_revisions').first().n, 0);
});

test('the runner can claim a bounded snapshot and report a result exactly once per lease', async t => {
  const f = await fixture(t);
  await f.login();
  assert.equal((await f.agent({action: 'claim'}, token())).status, 401);
  const {project} = (await f.owner('/projects', 'POST', {name: 'Runner'})).data;
  const repo = '/projects/' + project.id;
  const {file} = (await f.owner(repo + '/files', 'POST', saveBody('main.py', 'print("Saved")'))).data;
  await f.owner(repo + '/files', 'POST', saveBody('module.py', 'x=1'));
  const body = {language: 'python', fileId: file.id, baseVersion: 1, includeFiles: true, stdin: 'private input',
    content: Buffer.from('print("Override")').toString('base64')};
  assert.equal((await f.owner(repo + '/runs', 'POST', body)).status, 503);
  assert.equal((await f.agent({action: 'claim'})).data.job, null);
  assert.equal((await f.owner('/runner-status')).data.online, true);
  const queued = await f.owner(repo + '/runs', 'POST', body);
  assert.equal(queued.status, 202);
  const id = queued.data.id;
  assert.doesNotMatch(f.db.prepare('SELECT task FROM ra_code_jobs WHERE id=?').bind(id).first().task, /private input|main\.py/);
  const [a, b] = await Promise.all([f.agent({action: 'claim'}), f.agent({action: 'claim'})]);
  const claims = [a.data.job, b.data.job].filter(Boolean);
  assert.equal(claims.length, 1);
  const job = claims[0];
  assert.equal(job.id, id);
  assert.equal(job.files.length, 2);
  assert.equal(job.files.find(entry => entry.path === 'main.py').content, body.content);
  const finished = {action: 'finish', id, lease: job.lease, output: 'private result', exitCode: 0};
  assert.equal((await f.agent({...finished, lease: token()})).status, 409);
  assert.equal((await f.agent(finished)).status, 200);
  assert.equal((await f.agent(finished)).status, 200);
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM ra_code_audit WHERE action='run.finish'").first().n, 1);
  const stored = f.db.prepare('SELECT task,result FROM ra_code_jobs WHERE id=?').bind(id).first();
  assert.equal(stored.task, null);
  assert.doesNotMatch(stored.result, /private result/);
  assert.equal((await f.owner(repo + '/runs/' + id)).data.result.output, 'private result');
  assert.equal((await f.call(api + repo + '/runs/' + id)).status, 401);
});

test('Redmont Script evaluates source, input, loops and conditional expressions with a bounded step count', () => {
  const prints = [];
  runRedmont(`let name = input()
let total = number(input())
repeat 3
  set total = total + 2
end
if total >= 6 and not false
  print name + ": " + text(total)
else
  print "too low"
end`, 'Jackson\n2', value => prints.push(value));
  assert.deepEqual(prints, ['Jackson: 8']);
  assert.throws(() => runRedmont('if true\nprint 1', '', () => {}), /needs an end/);
  assert.throws(() => runRedmont('repeat 10000\nrepeat 10000\nend\nend', '', () => {}), /step limit/);
});
