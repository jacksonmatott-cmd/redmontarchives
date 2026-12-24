import {assistantKeys, codeConfiguration, seal, unseal} from './code-crypto.js';
import {uuidPattern} from './code-projects.js';
import {fail, json, rateLimit, requireUser} from './security.js';
import {answerArchive} from './search.js';
import {assistantNoticeVersion, promptHistoryDays} from './assistant-policy.js';

const dayMs = 86_400_000;
const pageSize = 25;
export const promptCutoff = () => Date.now() - promptHistoryDays * dayMs;
export const promptResults = ['pending', 'ai', 'archive-excerpts', 'failed'];

export function expiredPrompts(db) {
  return db.prepare(`DELETE FROM ra_assistant_prompts WHERE id IN (
    SELECT id FROM ra_assistant_prompts WHERE submitted_at<=? ORDER BY submitted_at LIMIT 500
  )`).bind(promptCutoff());
}

export async function assistantAccess(env, user) {
  if (!user) return {allowed: false, status: 401, reason: 'Log in to use the archive assistant.'};
  if (!codeConfiguration(env)) return {allowed: false, status: 503, reason: 'The archive assistant is temporarily unavailable.'};
  const settings = await env.DB.prepare(`SELECT s.paused,s.excerpts_only,c.assistant_blocked,c.suspended
    FROM ra_assistant_settings s LEFT JOIN ra_account_controls c ON c.user_id=? WHERE s.id=1`).bind(user.id).first();
  if (settings?.assistant_blocked || settings?.suspended) {
    return {allowed: false, status: 403, reason: 'Assistant access is restricted for this account.'};
  }
  if (!settings || settings.paused) return {allowed: false, status: 503, reason: 'The archive assistant is paused.'};
  return {allowed: true, status: 200, mode: env.GROQ_API_KEY && !settings.excerpts_only ? 'ai' : 'archive-excerpts'};
}

const promptContext = (id, userId) => 'prompt:' + id + ':' + userId;

export async function submitPrompt(request, env, user, body, org, options = {}) {
  requireUser(user);
  const value = body.question || body.query;
  const question = typeof value === 'string' ? value.trim() : '';
  if (question.length < 3 || question.length > 1000) fail(400, 'Enter a question between 3 and 1,000 characters.');
  if (body.noticeVersion !== assistantNoticeVersion) fail(409, 'Reload the assistant to see the current privacy notice before asking.');
  const access = await assistantAccess(env, user);
  if (!access.allowed) fail(access.status, access.reason);
  const {DB: db} = env;
  await rateLimit(db, request, 'ask', 15, 60);
  await expiredPrompts(db).run();
  const id = crypto.randomUUID();
  const keys = await assistantKeys(codeConfiguration(env).key);
  const auditQuestion=options.research?question+'\n\nResearch context: '+JSON.stringify({task:options.instruction,format:options.format,length:options.length,notes:options.context,history:options.history,selectedSources:options.providedSources}):question;
  const encrypted = await seal(keys, promptContext(id, user.id), auditQuestion);
  const saved = await db.prepare(`INSERT INTO ra_assistant_prompts(id,user_id,organization_id,ciphertext,submitted_at)
    SELECT ?,?,?,?,? FROM ra_assistant_settings s LEFT JOIN ra_account_controls c ON c.user_id=?
    WHERE s.id=1 AND s.paused=0 AND COALESCE(c.assistant_blocked,0)=0 AND COALESCE(c.suspended,0)=0
    RETURNING (SELECT excerpts_only FROM ra_assistant_settings WHERE id=1) AS excerpts_only`)
    .bind(id, user.id, org?.id ?? null, encrypted, Date.now(), user.id).first();
  if (!saved) fail(409, 'Assistant access changed. Reload the page to continue.');
  const mark = result => db.prepare('UPDATE ra_assistant_prompts SET result=? WHERE id=?').bind(result, id).run();
  let answer;
  try {
    answer = await answerArchive(env, question, org, !saved.excerpts_only, options);
  } catch (error) {
    await mark('failed');
    throw error;
  }
  await mark(answer.mode);
  return json(options.research?{...answer,prompt_id:id}:answer);
}

export async function listPrompts(db, filters, ownUserId) {
  const conditions = ['p.submitted_at>?'];
  const params = [promptCutoff()];
  const userId = ownUserId ?? filters.get('user');
  if (userId != null && userId !== '') {
    if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1) fail(400, 'Choose a valid account.');
    conditions.push('p.user_id=?');
    params.push(Number(userId));
  }
  if (ownUserId === undefined) {
    const username = filters.get('username')?.trim();
    if (username) {
      conditions.push('u.username=? COLLATE NOCASE');
      params.push(username);
    }
    const result = filters.get('result');
    if (result) {
      if (!promptResults.includes(result)) fail(400, 'Choose a valid result type.');
      conditions.push('p.result=?');
      params.push(result);
    }
  }
  const before = filters.get('before');
  if (before) {
    const [time, id, ...extra] = before.split('.');
    if (!/^\d{1,15}$/.test(time) || !uuidPattern.test(id || '') || extra.length) fail(400, 'Invalid history cursor.');
    conditions.push('(p.submitted_at,p.id)<(?,?)');
    params.push(Number(time), id);
  }
  const {results} = await db.prepare(`SELECT p.id,p.user_id,u.username,p.submitted_at,p.result,o.name AS organization
    FROM ra_assistant_prompts p JOIN users u ON u.id=p.user_id LEFT JOIN organizations o ON o.id=p.organization_id
    WHERE ${conditions.join(' AND ')} ORDER BY p.submitted_at DESC,p.id DESC LIMIT ?`)
    .bind(...params, pageSize + 1).all();
  const prompts = results.slice(0, pageSize);
  const last = prompts.at(-1);
  return {prompts, next: results.length > pageSize ? last.submitted_at + '.' + last.id : null};
}

export function checkPromptId(id) {
  if (typeof id !== 'string' || !uuidPattern.test(id)) fail(400, 'Choose a valid prompt.');
  return id;
}

export async function readPrompt(env, id, userId) {
  checkPromptId(id);
  const row = await env.DB.prepare(`SELECT user_id,ciphertext FROM ra_assistant_prompts
    WHERE id=? AND submitted_at>? ${userId === undefined ? '' : 'AND user_id=?'}`)
    .bind(id, promptCutoff(), ...(userId === undefined ? [] : [userId])).first();
  if (!row) fail(404, 'Prompt not found.');
  const config = codeConfiguration(env);
  if (!config) fail(503, 'Encrypted prompt history is temporarily unavailable.');
  try {
    return await unseal(await assistantKeys(config.key), promptContext(id, row.user_id), row.ciphertext);
  } catch {
    fail(503, 'This encrypted prompt could not be read.');
  }
}

export async function ownPromptHistory(request, env, url, user, id) {
  requireUser(user);
  const {DB: db} = env;
  if (request.method === 'GET' && !id) {
    await expiredPrompts(db).run();
    return json(await listPrompts(db, url.searchParams, user.id));
  }
  if (request.method === 'GET') return json({question: await readPrompt(env, id, user.id)});
  if (request.method === 'DELETE') {
    if (id) checkPromptId(id);
    const deleted = await db.prepare('DELETE FROM ra_assistant_prompts WHERE user_id=?' + (id ? ' AND id=?' : ''))
      .bind(user.id, ...(id ? [id] : [])).run();
    return json({deleted: deleted.meta.changes});
  }
  fail(405, 'Method not allowed.');
}
