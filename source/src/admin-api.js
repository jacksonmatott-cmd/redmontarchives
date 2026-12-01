import {checkPromptId, expiredPrompts, listPrompts, promptCutoff, readPrompt} from './assistant.js';
import {codeAudit} from './code-projects.js';
import {rawDocument, saveDocument} from './documents.js';
import {parseSources, plainText} from './content.js';
import {archiveOwner, fail, isAdmin, json} from './security.js';

const pageSize = 25;
const settingActions = {
  'pause-assistant': ['paused', 1],
  'resume-assistant': ['paused', 0],
  'use-archive-excerpts': ['excerpts_only', 1],
  'enable-provider': ['excerpts_only', 0]
};
const recordActions = {
  'publish-record': ['published', ['draft']],
  'unpublish-record': ['draft', ['published']],
  'trash-record': ['deleted', ['draft', 'published']],
  'restore-record': ['draft', ['deleted']]
};
const accountControls = {
  'suspend-account': ['suspended', 1],
  'restore-account': ['suspended', 0],
  'block-assistant': ['assistant_blocked', 1],
  'allow-assistant': ['assistant_blocked', 0]
};

const privateJSON = value => json(value, 200, {'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer'});

function positiveId(value, name) {
  if (!['number', 'string'].includes(typeof value) || !/^\d+$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value)) || Number(value) < 1) fail(400, 'Choose a valid ' + name + '.');
  return Number(value);
}

function before(filters) {
  const cursor = filters.get('before');
  return cursor ? positiveId(cursor, 'page cursor') : Number.MAX_SAFE_INTEGER;
}

async function list(db, query, bindings) {
  const {results} = await db.prepare(query + ' LIMIT ?').bind(...bindings, pageSize + 1).all();
  const items = results.slice(0, pageSize);
  return {items, next: results.length > pageSize ? items.at(-1).id : null};
}

async function overview(env) {
  const db = env.DB;
  const counts = await db.prepare(`SELECT
    (SELECT count(*) FROM users) AS accounts,
    (SELECT count(*) FROM ra_account_controls WHERE suspended=1) AS suspended,
    (SELECT count(*) FROM ra_assistant_prompts WHERE submitted_at>?) AS prompts,
    (SELECT count(*) FROM ra_corrections WHERE status='open') AS open_corrections,
    (SELECT count(*) FROM ra_assistant_prompts WHERE submitted_at<=?) AS expired,
    s.paused,s.excerpts_only FROM ra_assistant_settings s WHERE s.id=1`).bind(promptCutoff(), promptCutoff()).first();
  return {...counts, provider_configured: Boolean(env.GROQ_API_KEY)};
}

async function accounts(db, filters) {
  const query = filters.get('q')?.trim().slice(0, 80) || '';
  const rows = await list(db, `SELECT u.id,u.username,COALESCE(c.suspended,0) AS suspended,
    COALESCE(c.assistant_blocked,0) AS assistant_blocked,
    (SELECT count(*) FROM sessions WHERE user_id=u.id AND julianday(expires_at)>julianday('now')) AS sessions,
    (SELECT count(*) FROM ra_assistant_prompts WHERE user_id=u.id AND submitted_at>?) AS prompts
    FROM users u LEFT JOIN ra_account_controls c ON c.user_id=u.id
    WHERE u.id<? AND instr(lower(u.username),lower(?))>0 ORDER BY u.id DESC`, [promptCutoff(), before(filters), query]);
  return {...rows, items: rows.items.map(account => ({...account, owner: isAdmin(account)}))};
}

function statusFilter(filters, choices) {
  const status = filters.get('status') || '';
  if (status && !choices.includes(status)) fail(400, 'Choose a valid status.');
  return status;
}

function corrections(db, filters) {
  const status = statusFilter(filters, ['open', 'resolved']);
  return list(db, `SELECT c.id,c.kind,c.document_id,c.message,c.status,c.created_at,u.username
    FROM ra_corrections c JOIN users u ON u.id=c.reporter_user_id
    WHERE c.id<? ${status ? 'AND c.status=?' : ''} ORDER BY c.id DESC`, [before(filters), ...(status ? [status] : [])]);
}

function records(db, filters) {
  const status = statusFilter(filters, ['draft', 'published', 'deleted']);
  const state = "COALESCE(s.status,'published')";
  const q = filters.get('q')?.trim().slice(0, 200) || '';
  return list(db, `SELECT r.id,r.title,r.category,r.updated_at,${state} AS status,COALESCE(s.version,1) AS version
    FROM archive_records r LEFT JOIN ra_document_state s ON s.kind='record' AND s.document_id=r.id
    WHERE r.id<? AND instr(lower(r.title),lower(?))>0 ${status ? 'AND '+state+'=?' : ''}
    ORDER BY r.id DESC`, [before(filters), q, ...(status ? [status] : [])]);
}

const views = {
  accounts,
  corrections,
  records,
  audit: (db, filters) => list(db, `SELECT id,action,resource_id,occurred_at FROM ra_code_audit
    WHERE id<? AND (action GLOB 'admin.*' OR action GLOB 'session.*') ORDER BY id DESC`, [before(filters)])
};

async function changeAccount(db, action, body) {
  const id = positiveId(body.id, 'account');
  const account = await db.prepare('SELECT id,username FROM users WHERE id=?').bind(id).first();
  if (!account) fail(404, 'Account not found.');
  if (action === 'suspend-account' && isAdmin(account)) fail(403, 'The archive owner account cannot be suspended.');
  const changes = [];
  if (Object.hasOwn(accountControls, action)) {
    const [field, value] = accountControls[action];
    changes.push(db.prepare(`INSERT INTO ra_account_controls(user_id,${field}) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET ${field}=excluded.${field}`).bind(id, value));
  }
  if (action === 'revoke-sessions' || action === 'suspend-account') {
    changes.push(db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id));
  }
  if (action === 'clear-account-prompts') {
    changes.push(db.prepare('DELETE FROM ra_assistant_prompts WHERE user_id=?').bind(id));
  }
  const results = await db.batch([...changes, codeAudit(db, 'admin.' + action, String(id))]);
  return {affected: results[0].meta.changes};
}

async function changeRecord(db, action, body) {
  const id = positiveId(body.id, 'record');
  const version = positiveId(body.version, 'record revision');
  const record = await rawDocument(db, 'record', id);
  if (!record) fail(404, 'Record not found.');
  const [status, allowed] = recordActions[action];
  if (!allowed.includes(record.state_status) || version !== record.version) fail(409, 'This record changed. Reload the list and try again.');
  const owner = await db.prepare('SELECT id,username FROM users WHERE username=?').bind(archiveOwner).first();
  if (!owner) fail(409, 'Main archive record changes require the archive owner account.');
  await saveDocument(db, owner, 'record', {...record, status, version, sources: parseSources(record.sources)}, id, {ownerAction: action});
  return {affected: 1};
}

async function mutate(db, body) {
  const {action} = body;
  if (typeof action !== 'string') fail(400, 'Choose a valid admin action.');
  if (Object.hasOwn(accountControls, action) || action === 'revoke-sessions' || action === 'clear-account-prompts') {
    return changeAccount(db, action, body);
  }
  if (Object.hasOwn(recordActions, action)) return changeRecord(db, action, body);
  let statement, target = null;
  if (Object.hasOwn(settingActions, action)) {
    const [field, value] = settingActions[action];
    statement = db.prepare(`UPDATE ra_assistant_settings SET ${field}=? WHERE id=1`).bind(value);
  } else if (action === 'delete-prompt') {
    target = checkPromptId(body.id);
    statement = db.prepare('DELETE FROM ra_assistant_prompts WHERE id=?').bind(target);
  } else if (action === 'delete-expired-prompts') {
    statement = expiredPrompts(db);
  } else if (action === 'resolve-correction' || action === 'reopen-correction') {
    target = String(positiveId(body.id, 'correction'));
    if (!await db.prepare('SELECT 1 FROM ra_corrections WHERE id=?').bind(Number(target)).first()) fail(404, 'Correction not found.');
    statement = db.prepare('UPDATE ra_corrections SET status=? WHERE id=?')
      .bind(action === 'resolve-correction' ? 'resolved' : 'open', Number(target));
  } else {
    fail(400, 'Choose a valid admin action.');
  }
  const [result] = await db.batch([statement, codeAudit(db, 'admin.' + action, target)]);
  return {affected: result.meta.changes};
}

export async function adminAPI(env, method, action, body, filters) {
  const db = env.DB;
  if (method === 'POST' && action === '/action') return privateJSON(await mutate(db, body));
  if (method !== 'GET') fail(405, 'Method not allowed.');
  if (action === '/overview') return privateJSON(await overview(env));
  if (action === '/prompts') return privateJSON(await listPrompts(db, filters));
  if (action.startsWith('/prompts/')) {
    const id = action.slice('/prompts/'.length);
    const question = await readPrompt(env, id);
    await codeAudit(db, 'admin.view-prompt', id).run();
    return privateJSON({question});
  }
  if (action.startsWith('/records/')) {
    const record = await rawDocument(db, 'record', positiveId(action.slice('/records/'.length), 'record'));
    if (!record) fail(404, 'Record not found.');
    return privateJSON({text: plainText(record.content), version: record.version});
  }
  const view = action.slice(1);
  if (Object.hasOwn(views, view)) return privateJSON(await views[view](db, filters));
  fail(404, 'Admin tool not found.');
}
