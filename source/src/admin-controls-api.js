import {privateJSON} from './admin-data.js';
import {commandGroups, settingGroups} from './control-catalog.js';
import {
  changePageHold, correctionDetail, correctionQueue, moderateAccount, moderateCorrection, moderationAccounts, pagesForModeration
} from './moderation-controls.js';
import {activeStaff, changeStaff, staffDirectory} from './staff-controls.js';
import {changeJournal, exportOwnerAudit, exportServiceEvents, journalScope, serviceEvents} from './service-journal.js';
import {readinessReport, serviceCommand} from './service-controls.js';
import {saveSettings, selectSettings, siteSettings} from './site-settings.js';
import {fail, requireUser} from './security.js';

const accountCommands = new Set(['approve-signup', 'decline-signup', 'open-account-review', 'close-account-review',
  'organization-creation-permission', 'page-publishing-permission', 'correction-submission-permission']);
const holdCommands = new Set(['hold-organization-page', 'release-organization-page']);
const delegationCommands = {
  'add-correction-note': () => true,
  'correction-owner-review': () => true,
  'correction-priority': actor => actor.role === 'moderator',
  'resolve-correction': actor => actor.role === 'moderator' && actor.may_resolve,
  'reopen-correction': actor => actor.role === 'moderator' && actor.may_resolve,
  'hold-organization-page': actor => actor.role === 'moderator' && actor.may_hold,
  'release-organization-page': actor => actor.role === 'moderator' && actor.may_hold
};

const views = {
  '/moderation/accounts': moderationAccounts,
  '/moderation/corrections': correctionQueue,
  '/moderation/correction': (db, filters) => correctionDetail(db, filters.get('id')),
  '/moderation/pages': pagesForModeration,
  '/logging/events': serviceEvents,
  '/staffing/directory': staffDirectory
};

function exportFilters(body) {
  const filters = new URLSearchParams();
  for (const name of ['family', 'review']) {
    if (typeof body[name] === 'string' && body[name]) filters.set(name, body[name]);
  }
  return filters;
}

async function ownerCommand(env, body) {
  const {action} = body;
  if (typeof action !== 'string') fail(400, 'Choose a valid admin command.');
  const db = env.DB;
  const group = Object.entries(commandGroups).find(([, commands]) => Object.hasOwn(commands, action))?.[0];
  if (group === 'staffing') return privateJSON(await changeStaff(db, action, body));
  if (group === 'services') return serviceCommand(env, action);
  if (group === 'logging') {
    if (action === 'export-journal') return exportServiceEvents(db, exportFilters(body));
    if (action === 'export-owner-audit') return exportOwnerAudit(db);
    return privateJSON(await changeJournal(db, action, body));
  }
  if (group === 'moderation') {
    if (accountCommands.has(action)) return privateJSON(await moderateAccount(db, action, body));
    if (holdCommands.has(action)) return privateJSON(await changePageHold(db, action, body));
    return privateJSON(await moderateCorrection(db, action, body));
  }
  fail(400, 'Choose a valid admin command.');
}

export async function advancedControls(env, method, path, body, filters) {
  const db = env.DB;
  if (method === 'POST' && path === '/settings') return privateJSON(await saveSettings(db, body));
  if (method === 'POST' && path === '/action') return ownerCommand(env, body);
  if (method !== 'GET') fail(405, 'Method not allowed.');
  if (Object.hasOwn(views, path)) return privateJSON(await views[path](db, filters));
  const group = path.slice(1);
  if (Object.hasOwn(settingGroups, group)) {
    const {revision, values} = await siteSettings(db);
    return privateJSON({revision, settings: selectSettings(values, group)});
  }
  fail(404, 'Admin control not found.');
}

export async function staffDeskAPI(env, method, path, body, filters, user) {
  const db = env.DB;
  const actor = await activeStaff(db, requireUser(user));
  if (!actor) fail(403, 'This account has no active staff access.');
  const reviews = actor.role === 'moderator' || actor.role === 'editorial';
  if (method === 'GET' && path === '/profile') {
    const {values} = await siteSettings(db);
    return privateJSON({staff: actor, bulletin: values.staffBulletin, reviews, families: reviews ? [] : journalScope(actor)});
  }
  if (!reviews) {
    if (method === 'GET' && path === '/events') return privateJSON(await serviceEvents(db, filters, actor));
    if (method === 'GET' && path === '/readiness' && actor.role === 'operations') return privateJSON(await readinessReport(env));
    if (method === 'POST' && path === '/action' && body.action === 'export-journal') return exportServiceEvents(db, exportFilters(body), actor);
    fail(403, 'Your staff role does not include this tool.');
  }
  if (method === 'GET' && path === '/corrections') return privateJSON(await correctionQueue(db, filters, actor));
  if (method === 'GET' && path === '/correction') return privateJSON(await correctionDetail(db, filters.get('id'), actor));
  if (method === 'POST' && path === '/action') {
    const {action} = body;
    if (typeof action !== 'string' || !Object.hasOwn(delegationCommands, action) || !delegationCommands[action](actor)) {
      fail(403, 'Your staff permissions do not include this action.');
    }
    return privateJSON(holdCommands.has(action) ? await changePageHold(db, action, body, actor) : await moderateCorrection(db, action, body, actor));
  }
  fail(403, 'Your staff role does not include this tool.');
}
