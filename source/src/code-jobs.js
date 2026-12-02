import languages from '../runner/languages.json' with {type: 'json'};
import {digest, fail, token} from './security.js';
import {equal, seal, unseal} from './code-crypto.js';
import {codeAudit, decodeContent, getRevision, uuidPattern} from './code-projects.js';
import {siteSettings} from './site-settings.js';

const queueLifetime = 2 * 60_000;
const leaseLifetime = 90_000;
const resultLifetime = 30 * 60_000;
const onlineWindow = 60_000;
const maxJobBytes = 512 * 1024;
const maxJobFiles = 32;
const maxOutputBytes = 32 * 1024;
const maxStdinBytes = 16 * 1024;
const encoder = new TextEncoder();

function runnerHash(env) {
  const hash = env.REDMONT_CODE_RUNNER_HASH || '';
  return /^[A-Za-z0-9_-]{43}$/.test(hash) ? hash : '';
}

export async function runnerStatus(db, env) {
  const hash = runnerHash(env);
  if (!hash) return {configured: false, online: false};
  const row = await db.prepare('SELECT last_seen FROM ra_code_runner WHERE token_hash=?').bind(hash).first();
  return {configured: true, online: Boolean(row && Date.now() - row.last_seen <= onlineWindow)};
}

export async function queueRun(db, env, keys, project, body) {
  if (!(await siteSettings(db)).values.runnerJobsOpen) fail(503, 'New external runner jobs are paused.');
  const runtime = Object.hasOwn(languages, body.language) && languages[body.language];
  if (!runtime?.run) fail(400, 'Choose an installed runner language.');
  const selected = project.files.find(file => file.id === body.fileId);
  if (!selected) fail(404, 'Save the entry file before running it.');
  if (body.baseVersion !== selected.version) fail(409, 'The entry file changed. Reopen it before running.');
  const status = await runnerStatus(db, env);
  if (!status.online) fail(503, 'Connect the repository runner to use this runtime.');
  const stdin = typeof body.stdin === 'string' ? body.stdin : '';
  if (encoder.encode(stdin).length > maxStdinBytes) fail(413, 'Standard input is limited to 16 KiB.');
  const entries = body.includeFiles === true ? project.files : [selected];
  const override = body.content === undefined ? null : decodeContent(body.content, maxJobBytes);
  const size = entries.reduce((sum, file) => sum + (file.id === selected.id && override ? override.length : file.bytes), 0);
  if (entries.length > maxJobFiles || size > maxJobBytes) fail(413, 'A run can include up to 32 files and 512 KiB.');

  const files = [];
  for (const entry of entries) {
    const content = entry.id === selected.id && override ? body.content :
      (await getRevision(db, keys, project, entry.id)).content;
    files.push({path: entry.path, content});
  }
  const id = crypto.randomUUID();
  const now = Date.now();
  const task = await seal(keys, 'job:' + id + ':task', {language: body.language, main: selected.path, files, stdin});
  const [, queued] = await db.batch([
    db.prepare('DELETE FROM ra_code_jobs WHERE expires_at<=?').bind(now),
    db.prepare(`INSERT INTO ra_code_jobs(id,project_id,state,task,queued_at,expires_at)
      SELECT ?,?,'queued',?,?,? WHERE
      (SELECT COUNT(*) FROM ra_code_jobs WHERE state IN ('queued','running'))<3 AND
      (SELECT COUNT(*) FROM ra_code_jobs)<60`).bind(id, project.id, task, now, now + queueLifetime),
    db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at)
      SELECT 'run.queue',id,? FROM ra_code_jobs WHERE id=?`).bind(now, id)
  ]);
  if (!queued.meta.changes) fail(429, 'The run queue is full. Try again shortly.');
  return {id, state: 'queued'};
}

export async function getRun(db, keys, project, id) {
  const row = await db.prepare(`SELECT state,result FROM ra_code_jobs WHERE id=? AND project_id=? AND expires_at>?`)
    .bind(id, project.id, Date.now()).first();
  if (!row) fail(404, 'This run expired or its repository was deleted.');
  const result = row.result ? await unseal(keys, 'job:' + id + ':result', row.result) : null;
  return {id, state: row.state, result};
}

export async function runnerRequest(request, env, keys, body) {
  const db = env.DB;
  const raw = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') || '')?.[1];
  const hash = runnerHash(env);
  if (!hash || !raw || !equal(hash, await digest(raw))) fail(401, 'Invalid runner token.');

  const now = Date.now();
  if (body.action === 'claim') {
    const lease = token();
    const hashLease = await digest(lease);
    await db.prepare(`INSERT INTO ra_code_runner(token_hash,last_seen) VALUES(?,?)
      ON CONFLICT(token_hash) DO UPDATE SET last_seen=excluded.last_seen
      WHERE ra_code_runner.last_seen<=excluded.last_seen-15000`).bind(hash, now).run();
    const row = await db.prepare(`UPDATE ra_code_jobs SET state='running',lease_hash=?,expires_at=?
      WHERE id=(SELECT id FROM ra_code_jobs WHERE state='queued' AND expires_at>? ORDER BY queued_at LIMIT 1)
      RETURNING id,task`).bind(hashLease, now + leaseLifetime, now).first();
    if (!row) return {job: null};
    const task = await unseal(keys, 'job:' + row.id + ':task', row.task);
    return {job: {id: row.id, lease, ...task}};
  }

  if (body.action === 'finish') {
    if (!uuidPattern.test(body.id) || typeof body.lease !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.lease) ||
        typeof body.output !== 'string' || encoder.encode(body.output).length > maxOutputBytes ||
        !Number.isInteger(body.exitCode) || body.exitCode < 0 || body.exitCode > 255) {
      fail(400, 'Invalid run result.');
    }
    const result = {output: body.output, exitCode: body.exitCode, timedOut: body.timedOut === true,
      truncated: body.truncated === true};
    const payload = await seal(keys, 'job:' + body.id + ':result', result);
    const lease = await digest(body.lease);
    const [updated] = await db.batch([
      db.prepare(`UPDATE ra_code_jobs SET state='finished',result=?,task=NULL,expires_at=?
        WHERE id=? AND state='running' AND lease_hash=? AND expires_at>?`)
        .bind(payload, now + resultLifetime, body.id, lease, now),
      db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at)
        SELECT 'run.finish',?,? WHERE changes()=1`).bind(body.id, now)
    ]);
    if (!updated.meta.changes) {
      const old = await db.prepare(`SELECT 1 FROM ra_code_jobs WHERE id=? AND state='finished' AND lease_hash=?`)
        .bind(body.id, lease).first();
      if (!old) fail(409, 'This job is no longer assigned.');
    }
    return {ok: true};
  }
  fail(400, 'Unknown runner action.');
}
