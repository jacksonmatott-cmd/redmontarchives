import {adminPageRows, applyAdminChange, beforeId, booleanField, positiveId, textField} from './admin-data.js';
import {archiveOwner, fail, isAdmin} from './security.js';
import {sanctionSQL,leaveSQL,accountAccessSQL} from './sanctions.js';

const accountPermissions = {
  'organization-creation-permission': 'creation_blocked',
  'page-publishing-permission': 'publishing_blocked',
  'correction-submission-permission': 'corrections_blocked'
};
const accountQueues = {
  pending: "m.signup='pending'",
  declined: "m.signup='declined'",
  review: "m.review_note<>''",
  restricted: '(m.creation_blocked=1 OR m.publishing_blocked=1 OR m.corrections_blocked=1)'
};

export function moderationAccounts(db, filters) {
  const q = filters.get('q')?.trim().slice(0, 80) || '';
  const queue = filters.get('queue') || '';
  if (queue && !Object.hasOwn(accountQueues, queue)) fail(400, 'Choose an account queue.');
  return adminPageRows(db, `SELECT u.id,u.username,(u.username=?) AS owner,COALESCE(m.signup,'approved') AS signup,
    COALESCE(m.review_note,'') AS review_note,COALESCE(m.creation_blocked,0) AS creation_blocked,
    COALESCE(m.publishing_blocked,0) AS publishing_blocked,COALESCE(m.corrections_blocked,0) AS corrections_blocked
    FROM users u LEFT JOIN ra_moderation_accounts m ON m.user_id=u.id
    WHERE u.id<? AND instr(lower(u.username),lower(?))>0 ${queue ? 'AND ' + accountQueues[queue] : ''}
    ORDER BY u.id DESC`, [archiveOwner, beforeId(filters), q]);
}

export async function requireAllowed(db, user, permission, message) {
  if (!Object.values(accountPermissions).includes(permission)) throw new Error('Invalid moderation policy');
  const row = await db.prepare('SELECT ' + permission + ' AS blocked FROM ra_moderation_accounts WHERE user_id=?').bind(user.id).first();
  if (row?.blocked) fail(403, message);
  const action={creation_blocked:'organization-restriction',publishing_blocked:'publishing-restriction',corrections_blocked:'correction-restriction'}[permission];
  if(action&&!await db.prepare(`SELECT id FROM users u WHERE u.id=? AND ${sanctionSQL('u',[action])}`).bind(user.id).first())fail(403,message);
}

export async function moderateAccount(db, action, body) {
  const id = positiveId(body.id, 'account');
  const user = await db.prepare('SELECT id,username FROM users WHERE id=?').bind(id).first();
  if (!user) fail(404, 'Account not found.');
  if (isAdmin(user)) fail(403, 'Choose an archive account other than the owner.');
  let statement;
  if (action === 'approve-signup' || action === 'decline-signup') {
    const approve = action === 'approve-signup';
    statement = db.prepare(`UPDATE ra_moderation_accounts SET signup=?
      WHERE user_id=? AND (signup='pending' ${approve ? "OR signup='declined'" : ''})`)
      .bind(approve ? 'approved' : 'declined', id);
  } else if (action === 'close-account-review') {
    statement = db.prepare("UPDATE ra_moderation_accounts SET review_note='' WHERE user_id=? AND review_note<>''").bind(id);
  } else {
    const review = action === 'open-account-review';
    const field = review ? 'review_note' : accountPermissions[action];
    const value = review ? textField(body.note, 'Review note', 500) : 1 - booleanField(body.allowed);
    statement = db.prepare(`INSERT INTO ra_moderation_accounts(user_id,${field}) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET ${field}=excluded.${field}`).bind(id, value);
  }
  return applyAdminChange(db, statement, action, id);
}

const correctionColumns = `SELECT c.id,c.kind,c.document_id,c.status,c.created_at,u.username AS reporter,
  COALESCE(w.priority,1) AS priority,COALESCE(w.owner_review,0) AS owner_review,w.assigned_user_id,
  agent.username AS assignee,(p.id IS NOT NULL) AS page_exists,
  (h.page_id IS NOT NULL) AS page_held,h.correction_id AS hold_correction_id`;
const correctionJoins = `FROM ra_corrections c JOIN users u ON u.id=c.reporter_user_id
  LEFT JOIN ra_correction_work w ON w.correction_id=c.id LEFT JOIN users agent ON agent.id=w.assigned_user_id
  LEFT JOIN pages p ON c.kind='page' AND p.id=c.document_id LEFT JOIN ra_page_holds h ON h.page_id=p.id`;

export function correctionQueue(db, filters, actor = null) {
  const status = filters.get('status') || '';
  const priority = filters.get('priority') || '';
  const ownerReview = filters.get('ownerReview') === '1';
  if (status && !['open', 'resolved'].includes(status)) fail(400, 'Choose a correction status.');
  if (priority && !/^[1-3]$/.test(priority)) fail(400, 'Choose a priority.');
  const conditions = ['c.id<?'];
  const bindings = [beforeId(filters)];
  if (actor) { conditions.push('w.assigned_user_id=?'); bindings.push(actor.id); }
  if (status) { conditions.push('c.status=?'); bindings.push(status); }
  if (priority) { conditions.push('COALESCE(w.priority,1)=?'); bindings.push(Number(priority)); }
  if (ownerReview) conditions.push('w.owner_review=1');
  return adminPageRows(db, `${correctionColumns} ${correctionJoins}
    WHERE ${conditions.join(' AND ')} ORDER BY c.id DESC`, bindings);
}

export async function correctionDetail(db, rawId, actor = null) {
  const id = positiveId(rawId, 'correction');
  const report = await db.prepare(`${correctionColumns},c.message ${correctionJoins}
    WHERE c.id=? ${actor ? 'AND w.assigned_user_id=?' : ''}`).bind(id, ...(actor ? [actor.id] : [])).first();
  if (!report) fail(404, 'Correction not found in this queue.');
  const {results: notes} = await db.prepare(`SELECT n.id,n.note,n.occurred_at,u.username
    FROM ra_correction_notes n LEFT JOIN users u ON u.id=n.actor_user_id
    WHERE n.correction_id=? ORDER BY n.id DESC LIMIT 50`).bind(id).all();
  return {report, notes};
}

const staffCorrectionPermissions = {
  priority: "s.role='moderator'",
  resolution: "s.role='moderator' AND s.may_resolve=1",
  hold: "s.role='moderator' AND s.may_hold=1"
};

function assignedGuard(correctionId, actor, permission) {
  if (!actor) return ['1=1', []];
  const gate = staffCorrectionPermissions[permission] || "s.role IN ('moderator','editorial')";
  return [`EXISTS(SELECT 1 FROM ra_staff s JOIN ra_correction_work w ON w.assigned_user_id=s.user_id
    LEFT JOIN ra_account_controls a ON a.user_id=s.user_id
    WHERE w.correction_id=? AND s.user_id=? AND s.state='active' AND COALESCE(a.suspended,0)=0 AND ${accountAccessSQL('s','user_id')} AND ${leaveSQL('s','user_id')} AND ${gate})`,
    [correctionId, actor.id]];
}

export async function moderateCorrection(db, action, body, actor = null) {
  const id = positiveId(body.id, 'correction');
  const resolution = ['resolve-correction', 'reopen-correction'].includes(action);
  const permission = resolution ? 'resolution' : action === 'correction-priority' ? 'priority' : '';
  const [guard, bindings] = assignedGuard(id, actor, permission);
  let statement;
  if (resolution) {
    const status = action === 'resolve-correction' ? 'resolved' : 'open';
    statement = db.prepare(`UPDATE ra_corrections SET status=? WHERE id=? AND status<>? AND ${guard}`)
      .bind(status, id, status, ...bindings);
  } else if (action === 'add-correction-note') {
    const note = textField(body.note, 'Moderator note', 800);
    statement = db.prepare(`INSERT INTO ra_correction_notes(correction_id,actor_user_id,note,occurred_at)
      SELECT id,?,?,? FROM ra_corrections WHERE id=? AND ${guard}`).bind(actor?.id ?? null, note, Date.now(), id, ...bindings);
  } else {
    const priority = action === 'correction-priority';
    const field = priority ? 'priority' : 'owner_review';
    if (priority && ![1, 2, 3].includes(body.value)) fail(400, 'Choose a correction priority.');
    const value = priority ? body.value : booleanField(body.value);
    if (actor && !priority && value !== 1) fail(403, 'An owner must clear an owner-review request.');
    statement = db.prepare(`INSERT INTO ra_correction_work(correction_id,${field})
      SELECT id,? FROM ra_corrections WHERE id=? AND ${guard}
      ON CONFLICT(correction_id) DO UPDATE SET ${field}=excluded.${field}`).bind(value, id, ...bindings);
  }
  return applyAdminChange(db, statement, action, id, actor?.id);
}

export function pagesForModeration(db, filters) {
  const q = filters.get('q')?.trim().slice(0, 200) || '';
  const held = filters.get('held') === '1';
  return adminPageRows(db, `SELECT p.id,p.title,o.name AS organization,
    COALESCE(s.status,p.status) AS status,h.reason,h.occurred_at AS held_at
    FROM pages p JOIN organizations o ON o.id=p.organization_id
    LEFT JOIN ra_document_state s ON s.kind='page' AND s.document_id=p.id
    LEFT JOIN ra_page_holds h ON h.page_id=p.id
    WHERE p.id<? AND (instr(lower(p.title),lower(?))>0 OR instr(lower(o.name),lower(?))>0)
    ${held ? 'AND h.page_id IS NOT NULL' : ''} ORDER BY p.id DESC`, [beforeId(filters), q, q]);
}

export async function changePageHold(db, action, body, actor = null) {
  const pageId = positiveId(body.id, 'organization page');
  const correctionId = actor ? positiveId(body.correction, 'assigned correction') : null;
  const [guard, bindings] = assignedGuard(correctionId, actor, 'hold');
  const hold = action === 'hold-organization-page';
  const reportScope = actor ? `AND EXISTS(SELECT 1 FROM ra_corrections
    WHERE id=? AND kind='page' AND document_id=? ${hold ? "AND status='open'" : ''})` : '';
  const scope = actor ? [correctionId, pageId] : [];
  const statement = hold
    ? db.prepare(`INSERT INTO ra_page_holds(page_id,correction_id,reason,occurred_at)
        SELECT id,?,?,? FROM pages WHERE id=? AND ${guard} ${reportScope} ON CONFLICT(page_id) DO NOTHING`)
        .bind(correctionId, textField(body.note, 'Hold reason', 500), Date.now(), pageId, ...bindings, ...scope)
    : db.prepare(`DELETE FROM ra_page_holds WHERE page_id=? AND ${guard} ${reportScope}
        ${actor ? 'AND correction_id=?' : ''}`).bind(pageId, ...bindings, ...scope, ...(actor ? [correctionId] : []));
  return applyAdminChange(db, statement, action, pageId, actor?.id);
}
