import {adminPageRows, applyAdminChange, beforeId, booleanField, choiceField, positiveId, textField} from './admin-data.js';
import {staffAvailability, staffRoles} from './control-catalog.js';
import {fail, isAdmin} from './security.js';
import {accountAccessSQL,leaveSQL} from './sanctions.js';

const eligibleAccount = "COALESCE(a.suspended,0)=0 AND COALESCE(m.signup,'approved')='approved'";
const accountJoins = `LEFT JOIN ra_account_controls a ON a.user_id=u.id
  LEFT JOIN ra_moderation_accounts m ON m.user_id=u.id`;
const assignedRole = "s.role IN ('moderator','editorial')";
const permissions = {
  'staff-resolution-permission': ['may_resolve', "role='moderator'"],
  'staff-hold-permission': ['may_hold', "role='moderator'"],
  'staff-export-permission': ['may_export', "role IN ('operations','auditor')"]
};

export async function activeStaff(db, user) {
  if (!user || user.restricted) return null;
  return db.prepare(`SELECT u.id,u.username,s.role,s.title,s.availability,s.may_resolve,s.may_hold,s.may_export
    FROM users u JOIN ra_staff s ON s.user_id=u.id ${accountJoins}
    WHERE u.id=? AND s.state='active' AND ${eligibleAccount} AND ${accountAccessSQL('u')}`).bind(user.id).first();
}

export function staffDirectory(db, filters) {
  const q = filters.get('q')?.trim().slice(0, 80) || '';
  const state = filters.get('state') || '';
  if (state && !['active', 'paused', 'removed'].includes(state)) fail(400, 'Choose a staff state.');
  return adminPageRows(db, `SELECT u.id,u.username,s.role,s.state,s.title,s.availability,s.may_resolve,s.may_hold,s.may_export,
    (${eligibleAccount}) AS account_active,
    (SELECT count(*) FROM ra_correction_work w JOIN ra_corrections c ON c.id=w.correction_id
      WHERE w.assigned_user_id=u.id AND c.status='open') AS workload
    FROM users u JOIN ra_staff s ON s.user_id=u.id ${accountJoins}
    WHERE u.id<? AND instr(lower(u.username),lower(?))>0 ${state ? 'AND s.state=?' : ''}
    ORDER BY u.id DESC`, [beforeId(filters), q, ...(state ? [state] : [])]);
}

async function addStaff(db, body) {
  const username = textField(body.username, 'Existing username', 80);
  const role = choiceField(body.role, staffRoles, 'staff role');
  const user = await db.prepare('SELECT id,username FROM users WHERE username=?').bind(username).first();
  if (!user) fail(404, 'Account not found. Enter its exact username.');
  if (isAdmin(user)) fail(403, 'The owner already has administration access.');
  const statement = db.prepare(`INSERT INTO ra_staff(user_id,role)
    SELECT u.id,? FROM users u ${accountJoins} WHERE u.id=? AND ${eligibleAccount}
    ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,state='active',title='',availability='available',
    may_resolve=0,may_hold=0,may_export=0 WHERE ra_staff.state='removed'`).bind(role, user.id);
  return applyAdminChange(db, statement, 'add-staff', user.id);
}

async function assignCorrection(db, action, body) {
  const id = positiveId(body.correction, 'correction');
  if (action === 'unassign-correction') {
    const statement = db.prepare('UPDATE ra_correction_work SET assigned_user_id=NULL WHERE correction_id=? AND assigned_user_id IS NOT NULL').bind(id);
    return applyAdminChange(db, statement, action, id);
  }
  const staffId = positiveId(body.id, 'staff account');
  const statement = db.prepare(`INSERT INTO ra_correction_work(correction_id,assigned_user_id)
    SELECT c.id,u.id FROM ra_corrections c CROSS JOIN users u JOIN ra_staff s ON s.user_id=u.id ${accountJoins}
    WHERE c.id=? AND c.status='open' AND u.id=? AND s.state='active' AND s.availability='available'
      AND ${assignedRole} AND ${eligibleAccount} AND ${accountAccessSQL('u')} AND ${leaveSQL('u')}
    ON CONFLICT(correction_id) DO UPDATE SET assigned_user_id=excluded.assigned_user_id`).bind(id, staffId);
  return applyAdminChange(db, statement, action, id + ' → ' + staffId);
}

const transitions = {
  'pause-staff': ['paused', "state='active'"],
  'restore-staff': ['active', "state='paused'"],
  'remove-staff': ['removed', "state<>'removed'"]
};

export async function changeStaff(db, action, body) {
  if (action === 'add-staff') return addStaff(db, body);
  if (action === 'assign-correction' || action === 'unassign-correction') return assignCorrection(db, action, body);
  const id = positiveId(body.id, 'staff account');
  let statement;
  const followups = [];
  if (action === 'change-staff-role') {
    const role = choiceField(body.role, staffRoles, 'staff role');
    statement = db.prepare(`UPDATE ra_staff SET role=?,may_resolve=0,may_hold=0,may_export=0
      WHERE user_id=? AND state<>'removed' AND role<>?`).bind(role, id, role);
    if (['operations', 'auditor'].includes(role)) {
      followups.push(db.prepare(`UPDATE ra_correction_work SET assigned_user_id=NULL WHERE assigned_user_id=? AND
        EXISTS(SELECT 1 FROM ra_staff WHERE user_id=? AND role IN ('operations','auditor'))`).bind(id, id));
    }
  } else if (Object.hasOwn(transitions, action)) {
    const [state, from] = transitions[action];
    statement = db.prepare(`UPDATE ra_staff SET state=? WHERE user_id=? AND ${from}`).bind(state, id);
    if (action === 'remove-staff') {
      followups.push(db.prepare(`UPDATE ra_correction_work SET assigned_user_id=NULL WHERE assigned_user_id=? AND
        EXISTS(SELECT 1 FROM ra_staff WHERE user_id=? AND state='removed')`).bind(id, id));
    }
  } else {
    const setting = action === 'set-staff-title' ? ['title', '1=1', textField(body.title, 'Staff title', 64, true)]
      : action === 'set-staff-availability' ? ['availability', '1=1', choiceField(body.value, staffAvailability, 'availability')]
        : [...permissions[action], booleanField(body.allowed)];
    const [field, guard, value] = setting;
    statement = db.prepare(`UPDATE ra_staff SET ${field}=? WHERE user_id=? AND state<>'removed' AND ${guard}`).bind(value, id);
  }
  return applyAdminChange(db, statement, action, id, null, followups);
}
