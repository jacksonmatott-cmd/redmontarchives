import {allSettings, defaultSettings, settingGroups} from './control-catalog.js';
import {choiceField, textField} from './admin-data.js';
import {fail} from './security.js';

export async function siteSettings(db) {
  const row = await db.prepare('SELECT revision,values_json FROM ra_site_settings WHERE id=1').first();
  return {revision: row.revision, values: {...defaultSettings, ...JSON.parse(row.values_json)}};
}

function validateSetting(key, value) {
  const spec = allSettings[key];
  if (spec.type === 'boolean') {
    if (typeof value !== 'boolean') fail(400, 'Choose an enabled or disabled value for ' + spec.label.toLowerCase() + '.');
    return value;
  }
  if (spec.type === 'integer') {
    if (!Number.isSafeInteger(value) || value < spec.min || value > spec.max) {
      fail(400, spec.label + ' must be a whole number from ' + spec.min + ' to ' + spec.max + '.');
    }
    return value;
  }
  if (spec.type === 'choice') return choiceField(value, spec.choices, spec.label.toLowerCase());
  if (spec.type === 'datetime') {
    if (value === '') return value;
    const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? Date.parse(value + 'Z') : NaN;
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 16) !== value) fail(400, 'Enter a valid UTC expiration.');
    return value;
  }
  return textField(value, spec.label, spec.max, key !== 'siteName' && key !== 'heroHeading');
}

export function selectSettings(values, group) {
  return Object.fromEntries(Object.keys(settingGroups[group]).map(key => [key, values[key]]));
}

export async function saveSettings(db, body) {
  const {group, patch, revision} = body;
  if (typeof group !== 'string' || !Object.hasOwn(settingGroups, group) || !patch ||
      typeof patch !== 'object' || Array.isArray(patch) || !Number.isSafeInteger(revision) || revision < 0) fail(400, 'Choose a valid settings form.');
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(key => !Object.hasOwn(settingGroups[group], key))) fail(400, 'Choose settings from the current section.');
  const changes = Object.fromEntries(keys.map(key => [key, validateSetting(key, patch[key])]));
  if (changes.featuredRecord && !await db.prepare(`SELECT d.id FROM archive_records d
    LEFT JOIN ra_document_state s ON s.kind='record' AND s.document_id=d.id
    WHERE d.id=? AND COALESCE(s.status,'published')='published'`).bind(changes.featuredRecord).first()) {
    fail(400, 'Choose a published main archive record.');
  }
  const current = await siteSettings(db);
  if (revision !== current.revision) fail(409, 'Site settings changed in another tab. Refresh this section before applying changes.');
  const changed = keys.filter(key => changes[key] !== current.values[key]);
  if (!changed.length) return {affected: 0};
  const mutation = crypto.randomUUID();
  const now = Date.now();
  const [result] = await db.batch([
    db.prepare(`UPDATE ra_site_settings SET revision=revision+1,values_json=?,mutation_id=? WHERE id=1 AND revision=?`)
      .bind(JSON.stringify({...current.values, ...changes}), mutation, revision),
    ...changed.map(key => db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at)
      SELECT 'admin.change-setting',?,? FROM ra_site_settings WHERE id=1 AND mutation_id=?`).bind(key, now, mutation))
  ]);
  if (!result.meta.changes) fail(409, 'Site settings changed in another tab. Refresh this section before applying changes.');
  return {affected: changed.length};
}

export async function publicSiteSettings(db, settings) {
  const appearance = selectSettings(settings, 'customization');
  if (appearance.featuredRecord) {
    const record = await db.prepare(`SELECT d.id FROM archive_records d
      LEFT JOIN ra_document_state s ON s.kind='record' AND s.document_id=d.id
      WHERE d.id=? AND COALESCE(s.status,'published')='published'`).bind(appearance.featuredRecord).first();
    if (!record) appearance.featuredRecord = 0;
  }
  return {...appearance,
    maintenance: settings.maintenance,
    registrationsOpen: settings.registrationsOpen,
    signupReview: settings.signupReview,
    organizationsOpen: settings.organizationsOpen,
    correctionsOpen: settings.correctionsOpen,
    announcement: settings.announcement && (!settings.announcementUntil || Date.parse(settings.announcementUntil + 'Z') > Date.now())
      ? settings.announcement : ''
  };
}
