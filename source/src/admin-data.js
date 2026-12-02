import {fail, json} from './security.js';

export const privateJSON = (value, headers = {}) => json(value, 200, {
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  ...headers
});

export function positiveId(value, name) {
  if (!['number', 'string'].includes(typeof value) || !/^\d+$/.test(String(value)) ||
      !Number.isSafeInteger(Number(value)) || Number(value) < 1) fail(400, 'Choose a valid ' + name + '.');
  return Number(value);
}

export function beforeId(filters) {
  const cursor = filters.get('before');
  return cursor ? positiveId(cursor, 'page cursor') : Number.MAX_SAFE_INTEGER;
}

export async function adminPageRows(db, query, bindings, pageSize = 25) {
  const {results} = await db.prepare(query + ' LIMIT ?').bind(...bindings, pageSize + 1).all();
  const items = results.slice(0, pageSize);
  return {items, next: results.length > pageSize ? items.at(-1).id : null};
}

export function textField(value, label, max, allowBlank = false) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
      || (!allowBlank && !value.trim())) fail(400, label + ' must be ' + (allowBlank ? 'at most ' : '1 to ') + max + ' characters.');
  return value.trim();
}

export function choiceField(value, choices, label) {
  if (typeof value !== 'string' || !Object.hasOwn(choices, value)) fail(400, 'Choose a valid ' + label + '.');
  return value;
}

export function booleanField(value) {
  if (typeof value !== 'boolean') fail(400, 'Choose whether to enable this permission.');
  return value ? 1 : 0;
}

export async function applyAdminChange(db, statement, action, target, actor = null, followups = []) {
  const audit = db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at,actor_user_id)
    SELECT ?,?,?,? WHERE changes()>0`).bind('admin.' + action, String(target), Date.now(), actor);
  const [result] = await db.batch([statement, audit, ...followups]);
  if (!result.meta.changes) fail(409, 'The item changed or is no longer available. Refresh the list and retry.');
  return {affected: result.meta.changes};
}
