import {adminPageRows, applyAdminChange, beforeId, positiveId, privateJSON} from './admin-data.js';
import {journalFamilies} from './control-catalog.js';
import {codeAudit} from './code-projects.js';
import {fail} from './security.js';

const day = 86_400_000;
const journalCleanup = new WeakMap();
const journalSwitches = {
  auth: 'logAuth', registrations: 'logRegistrations', organizations: 'logOrganizations', publishing: 'logPublishing',
  corrections: 'logCorrections', assistant: 'logAssistant', failures: 'logFailures'
};

export function publicAction(path, method, body) {
  if (method === 'GET' || method === 'HEAD') return null;
  if (path === '/api/register') return {family: 'registrations', event: 'account-registration'};
  if (path === '/api/login' || path === '/api/logout') return {family: 'auth', event: path === '/api/login' ? 'account-sign-in' : 'account-sign-out'};
  if (path === '/api/ask' || path === '/api/organization-ai' || path === '/api/research/jobs') return {family: 'assistant', event: 'assistant-request'};
  if (/^\/api\/documents\/(record|page)\/\d+\/report$/.test(path)) return {family: 'corrections', event: 'correction-submitted'};
  const editing = path.match(/^\/api\/documents\/(record|page)\/\d+(?:\/(details|duplicate|restore))?$/);
  const page = editing?.[1] === 'page' || path === '/api/create-page' || path === '/api/organization-page-create' ||
    path === '/api/organization-manage' || /^\/api\/organizations\/(?:id\/)?[^/]+\/pages$/.test(path) ||
    (path === '/api/documents' && body.kind === 'page');
  if (page || editing || path === '/api/archive-post' || path === '/api/documents') {
    return {family: 'publishing', event: page ? 'organization-page-change' : 'main-record-change', page};
  }
  if (path === '/api/organizations' || path === '/api/create-organization') return {family: 'organizations', event: 'organization-created'};
  if (/^\/api\/organizations\/(?:id\/)?[^/]+(?:\/members)?$/.test(path)) return {family: 'organizations', event: 'organization-changed'};
  return null;
}

export async function journalResponse(db, context, response) {
  const {settings, operation, requestId, actorId} = context;
  if (!settings || !requestId) return;
  const status = response.status;
  const authResult = operation?.family === 'auth' && [401, 403].includes(status);
  const assistantResult = operation?.family === 'assistant' && status !== 429;
  const classifications = [];
  if (operation && (status < 300 || authResult || assistantResult) &&
      !(operation.event === 'account-sign-out' && !actorId)) classifications.push(operation);
  if (status >= 500) classifications.push({family: 'failures', event: (operation?.family || 'archive') + '-unavailable'});
  const now = Date.now();
  try {
    const writes = classifications.filter(event => settings[journalSwitches[event.family]]).map(({family, event}) => {
      const actor = status < 300 && !['assistant', 'failures'].includes(family) ? actorId ?? null : null;
      const limitRepeated = family === 'failures' || authResult || (assistantResult && status >= 400);
      return db.prepare(`INSERT INTO ra_service_events(family,event,actor_user_id,status,request_id,occurred_at,expires_at)
        SELECT ?,?,?,?,?,?,? ${limitRepeated ? `WHERE NOT EXISTS(SELECT 1 FROM ra_service_events
          WHERE family=? AND event=? AND status=? AND occurred_at>?)` : ''}`)
        .bind(family, event, actor, status, requestId, now, now + settings.journalDays * day,
          ...(limitRepeated ? [family, event, status, now - 60_000] : []));
    });
    if (!writes.length) return;
    if (now >= (journalCleanup.get(db) || 0)) {
      journalCleanup.set(db, now + 3_600_000);
      writes.push(expiredEntries(db, now));
    }
    await db.batch(writes);
  } catch (error) {
    journalCleanup.delete(db);
    console.error('Service journal write failed:', error.name);
  }
}

export function journalScope(actor = null) {
  if (!actor) return Object.keys(journalFamilies);
  if (actor.role === 'auditor') return Object.keys(journalFamilies).filter(family => family !== 'assistant');
  if (actor.role === 'operations') return ['organizations', 'publishing', 'failures'];
  fail(403, 'Journal access requires a journal reviewer or service operator role.');
}

function journalQuery(filters, actor, paginate) {
  const families = journalScope(actor);
  const family = filters.get('family');
  if (family && !families.includes(family)) fail(400, 'Choose a journal event type.');
  const when = filters.get('review') || '';
  if (when && !['open', 'reviewed'].includes(when)) fail(400, 'Choose a review state.');
  const scope = family ? [family] : families;
  const select = `SELECT e.id,e.family,e.event,e.status,e.request_id,e.occurred_at,e.expires_at,e.reviewed_at,
    e.actor_user_id,u.username FROM ra_service_events e LEFT JOIN users u ON u.id=e.actor_user_id
    WHERE e.expires_at>? AND e.family IN (${scope.map(() => '?').join(',')})
    ${paginate ? 'AND e.id<?' : ''} ${when ? 'AND e.reviewed_at IS ' + (when === 'open' ? 'NULL' : 'NOT NULL') : ''}
    ORDER BY e.id DESC`;
  return [select, [Date.now(), ...scope, ...(paginate ? [beforeId(filters)] : [])]];
}

export function serviceEvents(db, filters, actor = null) {
  const [query, bindings] = journalQuery(filters, actor, true);
  return adminPageRows(db, query, bindings);
}

const exported = (name, items, limited) => privateJSON({exported_at: new Date().toISOString(), items, limited},
  {'Content-Disposition': 'attachment; filename="' + name + '.json"'});
const exportLimit = 1000;

export async function exportServiceEvents(db, filters, actor = null) {
  if (actor && !actor.may_export) fail(403, 'The owner must grant journal export access.');
  const [query, bindings] = journalQuery(filters, actor, false);
  const {results} = await db.prepare(query + ' LIMIT ?').bind(...bindings, exportLimit + 1).all();
  await db.prepare('INSERT INTO ra_code_audit(action,occurred_at,actor_user_id) VALUES(?,?,?)')
    .bind('admin.export-journal', Date.now(), actor?.id ?? null).run();
  return exported('Redmont-Service-Journal', results.slice(0, exportLimit), results.length > exportLimit);
}

export async function exportOwnerAudit(db) {
  const {results} = await db.prepare(`SELECT a.id,a.action,a.resource_id,a.occurred_at,a.actor_user_id,u.username
    FROM ra_code_audit a LEFT JOIN users u ON u.id=a.actor_user_id ORDER BY a.id DESC LIMIT ?`).bind(exportLimit + 1).all();
  await codeAudit(db, 'admin.export-owner-audit').run();
  return exported('Redmont-Admin-Audit', results.slice(0, exportLimit), results.length > exportLimit);
}

function expiredEntries(db, now) {
  return db.prepare(`DELETE FROM ra_service_events WHERE id IN (SELECT id FROM ra_service_events
    WHERE expires_at<=? ORDER BY expires_at LIMIT 500)`).bind(now);
}

export async function changeJournal(db, action, body) {
  if (action === 'prune-journal') {
    const [result] = await db.batch([
      expiredEntries(db, Date.now()),
      codeAudit(db, 'admin.prune-journal')
    ]);
    return {affected: result.meta.changes};
  }
  const id = positiveId(body.id, 'journal event');
  const review = action === 'review-journal-event';
  const statement = db.prepare(`UPDATE ra_service_events SET reviewed_at=?
    WHERE id=? AND expires_at>? AND reviewed_at IS ${review ? 'NULL' : 'NOT NULL'}`)
    .bind(review ? Date.now() : null, id, Date.now());
  return applyAdminChange(db, statement, action, id);
}
