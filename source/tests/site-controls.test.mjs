import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../src/worker.js';
import {openDatabase} from '../tools/local-db.mjs';
import {createCodeWorkspaceSecret} from '../src/code-crypto.js';
import {codeSequence} from '../src/code-shortcut.js';
import {hashPassword} from '../src/security.js';
import {migrations} from '../src/schema.generated.js';
import {commandGroups, controlSections, settingGroups} from '../src/control-catalog.js';
import {assistantNoticeVersion} from '../src/assistant-policy.js';

const password = 'Synthetic-Site-Controls-2026!';
const ownerPassword = 'Synthetic-Console-Controls-2026!';
const desk = '/api/code-workspace/admin/controls';
const ownerUI = '/code-workspace/central/admin/controls';
const accountCookie = result => result.headers.get('set-cookie')?.split(';')[0];
const expect = (result, status = 200) => {
  assert.equal(result.status, status, JSON.stringify(result.body));
  return result.body;
};

async function fixture(t, previous = false) {
  const db = openDatabase(':memory:', false);
  t.after(() => db.close());
  const hash = await hashPassword(password);
  if (previous) {
    db.exec('CREATE TABLE ra_schema_migrations(id TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT DEFAULT CURRENT_TIMESTAMP)');
    for (const migration of migrations.filter(row => row.id < '005-')) {
      db.batch([...migration.statements.map(sql => db.prepare(sql)),
        db.prepare('INSERT INTO ra_schema_migrations(id,checksum) VALUES(?,?)').bind(migration.id, migration.checksum)]);
    }
    db.prepare('INSERT INTO users(id,username,password_hash) VALUES(45,?,?)').bind('returning', hash).run();
    db.prepare("INSERT INTO ra_code_audit(action,resource_id,occurred_at) VALUES('admin.view-prompt','retained-pointer',?)").bind(Date.now()).run();
  }
  const env = {
    DB: db,
    REDMONT_CODE_WORKSPACE: await createCodeWorkspaceSecret(ownerPassword),
    ASSETS: {fetch: async () => new Response('<!doctype html><title>Public Archive</title>')}
  };
  let sequence = 1;
  async function call(path, options = {}) {
    const {method = 'GET', cookie, body, origin} = options;
    const request = new Request('https://archives.test' + path, {
      method,
      headers: {'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.' + (1 + (sequence++ % 250)),
        ...(cookie ? {Cookie: cookie} : {}), ...(origin ? {Origin: origin} : {})},
      ...(body === undefined ? {} : {body: JSON.stringify(body)})
    });
    const response = await worker.fetch(request, env, {});
    const content = await response.text();
    return {status: response.status, headers: response.headers,
      body: response.headers.get('content-type')?.includes('application/json') ? JSON.parse(content) : content};
  }
  expect(await call('/api/health'));
  db.prepare('INSERT INTO users(username,password_hash) VALUES(?,?)').bind('kaelzvx', hash).run();
  const owner = await call('/api/login', {method: 'POST', body: {username: 'kaelzvx', password}});
  expect(owner);
  const entry = await call('/api/code-workspace/entry', {method: 'POST', body: {keys: codeSequence}});
  expect(entry);
  const signin = await call('/api/code-workspace/login', {
    method: 'POST', cookie: accountCookie(entry), body: {username: 'kaelzvx', password: ownerPassword}
  });
  expect(signin);
  const ownerCookie = accountCookie(signin);
  const admin = (path, options = {}) => call(desk + path, {cookie: ownerCookie, ...options});
  const act = (action, fields = {}) => admin('/action', {method: 'POST', body: {action, ...fields}});
  const settings = async (group, patch) => {
    const {revision} = expect(await admin('/' + group));
    return admin('/settings', {method: 'POST', body: {revision, group, patch}});
  };
  const register = username => call('/api/register', {method: 'POST', body: {username, password}});
  const login = username => call('/api/login', {method: 'POST', body: {username, password}});
  const post = (path, body, user) => call(path, {method: 'POST', body, cookie: accountCookie(user)});
  const org = async user => expect(await post('/api/create-organization', {name: 'Test Society'}, user), 201).organization;
  const page = async (user, orgId, slug = 'public-notes') => expect(await post('/api/create-page', {
    organization_id: orgId, title: 'Bluewater published notes', content: '<p>Bluewater minutes from a public meeting.</p>', slug, status: 'published'
  }, user), 201).document;
  const record = async (status = 'published', title = 'Bluewater main record') => expect(await post('/api/documents', {
    kind: 'record', title, status, category: 'Government', content: '<p>Bluewater main archive history.</p>'
  }, owner), 201).document;
  const report = async (target, user) => expect(await post('/api/documents/' + target.kind + '/' + target.id + '/report', {
    message: 'Please verify the date in this report.'
  }, user), 201).id;
  return {db, env, call, admin, owner, ownerCookie, settings, act, register, login, post, org, page, record, report};
}

test('the new control catalog contains thirteen distinct controls in each of five sections', () => {
  const identifiers = Object.keys(controlSections).flatMap(section => {
    const entries = [...Object.keys(settingGroups[section]), ...Object.keys(commandGroups[section])];
    assert.equal(entries.length, 13, section);
    return entries;
  });
  assert.equal(new Set(identifiers).size, 65);
  assert.ok(!identifiers.includes('pause-assistant'));
});

test('customization supports live values, safe inputs, bounded public fields and concurrent settings changes', async t => {
  const f = await fixture(t);
  const document = await f.record();
  const draft = await f.record('draft', 'Private draft title');
  expect(await f.call(ownerUI), 404);
  const screen = await f.call(ownerUI, {cookie: f.ownerCookie});
  assert.match(expect(screen), /Advanced controls/);
  assert.equal(screen.headers.get('cache-control'), 'no-store');
  expect(await f.call(desk + '/customization', {cookie: accountCookie(f.owner)}), 401);
  const changes = {
    siteName: 'Bluewater & Redmont', heroEyebrow: 'Research notes', heroHeading: 'Bluewater archive\nOpen to the public',
    heroIntro: 'Community history and records', footerMotto: 'Published for readers', accent: 'emerald',
    defaultAppearance: 'light', readingWidth: 'narrow', readingScale: 'large', homeRecentCount: 0,
    featuredRecord: document.id, showCollections: false, showLibrary: false
  };
  assert.equal(expect(await f.settings('customization', changes)).affected, 13);
  const publicData = expect(await f.call('/api/site'));
  for (const [key, value] of Object.entries(changes)) assert.equal(publicData[key], value, key);
  for (const key of ['staffBulletin', 'journalDays', 'logAuth', 'runnerJobsOpen']) assert.equal(Object.hasOwn(publicData, key), false, key);
  expect(await f.settings('customization', {featuredRecord: draft.id}), 400);
  expect(await f.settings('customization', {accent: 'url(https://elsewhere.test)'}), 400);
  expect(await f.settings('customization', {staffBulletin: 'wrong scope'}), 400);
  expect(await f.settings('customization', {homeRecentCount: '8'}), 400);
  const {revision} = expect(await f.admin('/customization'));
  const submit = patch => f.admin('/settings', {method: 'POST', body: {revision, group: 'customization', patch}});
  const race = await Promise.all([submit({footerMotto: 'First tab'}), submit({heroEyebrow: 'Second tab'})]);
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
  expect(await f.call('/api/code-workspace/admin/action', {method: 'POST', cookie: f.ownerCookie,
    body: {action: 'unpublish-record', id: document.id, version: document.version}
  }));
  assert.equal(expect(await f.call('/api/site')).featuredRecord, 0);
  const audit = expect(await f.act('export-owner-audit')).items;
  assert.equal(audit.filter(event => event.action === 'admin.change-setting').length, 14);
  assert.ok(!JSON.stringify(audit).includes('Published for readers'));
});

test('moderation gates approvals, individual permissions and every public entry point for a held page', async t => {
  const f = await fixture(t);
  expect(await f.settings('moderation', {signupReview: true}));
  const waiting = await f.register('applicant');
  const {user: applicant, pending} = expect(waiting, 201);
  assert.equal(pending, true);
  assert.equal(accountCookie(waiting), undefined);
  const rejected = expect(await f.register('otherApplicant'), 201).user;
  assert.equal(expect(await f.admin('/moderation/accounts?queue=pending')).items.length, 2);
  expect(await f.login('applicant'), 403);
  expect(await f.act('decline-signup', {id: rejected.id}));
  expect(await f.login('otherApplicant'), 403);
  expect(await f.act('approve-signup', {id: applicant.id}));
  expect(await f.settings('moderation', {signupReview: false}));
  expect(await f.login('otherApplicant'), 403);
  const editor = await f.login('applicant');
  expect(editor);
  const reporter = await f.register('correctionReader');
  expect(reporter, 201);

  expect(await f.act('open-account-review', {id: applicant.id, note: 'Verify the submitted association.'}));
  const queued = expect(await f.admin('/moderation/accounts?queue=review')).items;
  assert.equal(queued[0].review_note, 'Verify the submitted association.');
  expect(await f.act('close-account-review', {id: applicant.id}));
  assert.deepEqual(expect(await f.admin('/moderation/accounts?queue=review')).items, []);

  const permission = (action, id, allowed) => f.act(action, {id, allowed});
  expect(await permission('organization-creation-permission', applicant.id, false));
  for (const url of ['/api/organizations', '/api/create-organization']) {
    expect(await f.post(url, {name: 'Could not publish'}, editor), 403);
  }
  expect(await permission('organization-creation-permission', applicant.id, true));
  const organization = await f.org(editor);
  expect(await permission('page-publishing-permission', applicant.id, false));
  expect(await f.post('/api/organization-page-create', {organization_id: organization.id, title: 'Test page',
    slug: 'cannot-publish', status: 'published', content: '<p>Draft notes.</p>'}, editor), 403);
  expect(await f.post('/api/create-page', {organization_id: organization.id, title: 'Test draft',
    slug: 'draft-notes', status: 'draft', content: '<p>Draft notes.</p>'}, editor), 201);
  expect(await permission('page-publishing-permission', applicant.id, true));
  const page = await f.page(editor, organization.id);
  const reportId = expect(reporter, 201).user.id;
  expect(await permission('correction-submission-permission', reportId, false));
  expect(await f.post('/api/documents/page/' + page.id + '/report', {message: 'A blocked correction test.'}, reporter), 403);
  expect(await permission('correction-submission-permission', reportId, true));
  const correction = await f.report(page, reporter);
  expect(await f.act('correction-priority', {id: correction, value: 3}));
  expect(await f.act('add-correction-note', {id: correction, note: 'Review original meeting date.'}));
  expect(await f.act('correction-owner-review', {id: correction, value: true}));
  const caseFile = expect(await f.admin('/moderation/correction?id=' + correction));
  assert.equal(caseFile.report.priority, 3);
  assert.equal(caseFile.report.owner_review, 1);
  assert.match(caseFile.notes[0].note, /meeting date/);

  const direct = '/api/organization-page/test-society/public-notes';
  expect(await f.call(direct));
  expect(await f.act('hold-organization-page', {id: page.id, note: 'Verify the publication.'}));
  assert.equal(expect(await f.admin('/moderation/pages?held=1')).items[0].reason, 'Verify the publication.');
  expect(await f.call(direct), 404);
  expect(await f.call('/api/documents/page/' + page.id), 404);
  expect(await f.call('/api/documents/page/' + page.id + '/details'), 404);
  assert.deepEqual(expect(await f.call('/api/search?q=bluewater')).results, []);
  assert.deepEqual(expect(await f.call('/api/organizations/test-society/pages')).pages, []);
  assert.equal(expect(await f.call('/api/stats')).pages, 0);
  assert.doesNotMatch(expect(await f.call('/feed.xml')), /public-notes|Bluewater/);
  assert.doesNotMatch(expect(await f.call('/sitemap.xml')), /public-notes/);
  assert.deepEqual(expect(await f.post('/api/ask', {question: 'Bluewater minutes', noticeVersion: assistantNoticeVersion}, reporter)).sources, []);
  const ownerView = expect(await f.call(direct, {cookie: accountCookie(editor)}));
  assert.equal(ownerView.document.on_hold, 1);
  expect(await f.call('/api/documents/page/' + page.id, {method: 'PUT', body: {...page, status: 'published'},
    cookie: accountCookie(editor)}), 409);
  expect(await f.act('release-organization-page', {id: page.id}));
  const restored = expect(await f.call(direct));
  assert.equal(restored.document.version, page.version);
  assert.equal(restored.document.on_hold, 0);
  assert.match(restored.document.content, /Bluewater minutes/);
});

test('staff roles, assignments and grants affect live permissions without opening owner tools', async t => {
  const f = await fixture(t);
  const moderator = await f.register('moderatorOne');
  const reviewer = await f.register('reviewerTwo');
  const operator = await f.register('operatorThree');
  const id = user => user.body.user.id;
  const moderatorId = id(moderator);
  const staff = (account, path, options = {}) => f.call('/api/staff' + path, {cookie: accountCookie(account), ...options});
  const delegate = (account, action, body) => staff(account, '/action', {method: 'POST', body: {action, ...body}});
  const archive = await f.org(reviewer);
  const page = await f.page(reviewer, archive.id);
  const unrelated = await f.page(reviewer, archive.id, 'other-page');
  const correction = await f.report(page, reviewer);
  const another = await f.report(unrelated, reviewer);
  expect(await f.settings('staffing', {staffBulletin: 'Check the review queue this week.'}));
  expect(await staff(moderator, '/profile'), 403);
  expect(await f.call('/staff', {cookie: accountCookie(moderator)}), 404);
  expect(await f.act('add-staff', {username: 'moderatorOne', role: 'moderator'}));
  expect(await f.act('add-staff', {username: 'reviewerTwo', role: 'editorial'}));
  expect(await f.act('add-staff', {username: 'operatorThree', role: 'operations'}));
  expect(await f.act('set-staff-title', {id: moderatorId, title: 'Moderation lead'}));
  expect(await f.act('set-staff-availability', {id: moderatorId, value: 'away'}));
  expect(await f.act('assign-correction', {id: moderatorId, correction}), 409);
  expect(await f.act('set-staff-availability', {id: moderatorId, value: 'available'}));
  expect(await f.act('assign-correction', {id: moderatorId, correction}));
  expect(await f.act('assign-correction', {id: id(reviewer), correction: another}));
  const profile = expect(await staff(moderator, '/profile'));
  assert.equal(profile.staff.title, 'Moderation lead');
  assert.equal(profile.bulletin, 'Check the review queue this week.');
  assert.match(expect(await f.call('/staff', {cookie: accountCookie(moderator)})), /Staff desk/);
  assert.deepEqual(expect(await staff(moderator, '/corrections')).items.map(row => row.id), [correction]);
  expect(await staff(moderator, '/correction?id=' + another), 404);
  expect(await delegate(reviewer, 'correction-priority', {id: another, value: 2}), 403);
  expect(await delegate(moderator, 'resolve-correction', {id: correction}), 403);
  expect(await delegate(moderator, 'hold-organization-page', {id: page.id, correction, note: 'Urgent hold.'}), 403);
  expect(await f.act('staff-resolution-permission', {id: moderatorId, allowed: true}));
  expect(await f.act('staff-hold-permission', {id: moderatorId, allowed: true}));
  expect(await delegate(moderator, 'hold-organization-page', {id: unrelated.id, correction, note: 'Wrong scope.'}), 409);
  expect(await delegate(moderator, 'hold-organization-page', {id: page.id, correction, note: 'Review date.'}));
  expect(await delegate(moderator, 'release-organization-page', {id: page.id, correction}));
  expect(await delegate(moderator, 'add-correction-note', {id: correction, note: 'Cross-checked original source.'}));
  expect(await delegate(moderator, 'resolve-correction', {id: correction}));
  expect(await delegate(moderator, 'reopen-correction', {id: correction}));
  expect(await delegate(moderator, 'add-staff', {username: 'moderatorOne', role: 'auditor'}), 403);
  expect(await f.call('/api/code-workspace/admin/prompts', {cookie: accountCookie(moderator)}), 401);
  expect(await f.call(ownerUI, {cookie: accountCookie(moderator)}), 404);
  expect(await f.act('pause-staff', {id: moderatorId}));
  expect(await staff(moderator, '/corrections'), 403);
  expect(await f.call('/staff', {cookie: accountCookie(moderator)}), 404);
  expect(await f.act('restore-staff', {id: moderatorId}));
  expect(await staff(moderator, '/corrections'));
  expect(await f.act('unassign-correction', {correction}));
  expect(await delegate(moderator, 'add-correction-note', {id: correction, note: 'No longer assigned.'}), 409);
  expect(await f.act('assign-correction', {id: moderatorId, correction}));
  expect(await f.act('change-staff-role', {id: moderatorId, role: 'auditor'}));
  const roster = expect(await f.admin('/staffing/directory?q=moderator')).items[0];
  assert.deepEqual([roster.may_resolve, roster.may_hold, roster.may_export, roster.workload], [0, 0, 0, 0]);
  expect(await staff(moderator, '/corrections'), 403);
  expect(await delegate(operator, 'export-journal', {}), 403);
  expect(await f.act('staff-export-permission', {id: id(operator), allowed: true}));
  const data = expect(await delegate(operator, 'export-journal', {}));
  assert.ok(data.items.every(event => ['organizations', 'publishing', 'failures'].includes(event.family)));
  expect(await f.act('assign-correction', {id: id(reviewer), correction}));
  expect(await f.act('remove-staff', {id: id(reviewer)}));
  assert.equal(expect(await f.admin('/moderation/correction?id=' + correction)).report.assigned_user_id, null);
  expect(await staff(reviewer, '/profile'), 403);
  const audit = expect(await f.act('export-owner-audit')).items;
  assert.ok(audit.some(event => event.action === 'admin.resolve-correction' && event.username === 'moderatorOne'));
  assert.ok(audit.some(event => event.action === 'admin.export-journal' && event.username === 'operatorThree'));
});

test('journal capture, review, retention and exports use bounded metadata without prompt contents', async t => {
  const f = await fixture(t);
  const switches = Object.fromEntries(['logAuth', 'logRegistrations', 'logOrganizations', 'logPublishing',
    'logCorrections', 'logAssistant', 'logFailures'].map(name => [name, true]));
  expect(await f.settings('logging', {...switches, journalDays: 7}));
  const user = await f.register('journalReader');
  expect(user, 201);
  const session = await f.login('journalReader');
  expect(session);
  const org = await f.org(user);
  const target = await f.page(user, org.id);
  await f.report(target, user);
  expect(await f.post('/api/ask', {question: 'Never copied into journal: Bluewater minutes', noticeVersion: assistantNoticeVersion}, user));
  expect(await f.settings('services', {registrationsOpen: false}));
  const blocked = await f.register('privacyTestName');
  expect(blocked, 503);
  const journal = expect(await f.act('export-journal'));
  assert.deepEqual([...new Set(journal.items.map(event => event.family))].sort(),
    ['assistant', 'auth', 'corrections', 'failures', 'organizations', 'publishing', 'registrations']);
  const assistant = journal.items.find(event => event.family === 'assistant');
  assert.equal(assistant.actor_user_id, null);
  assert.equal(assistant.username, null);
  assert.equal(assistant.expires_at - assistant.occurred_at, 7 * 86_400_000);
  assert.equal(journal.items.find(event => event.family === 'failures').request_id, blocked.headers.get('x-request-id'));
  assert.doesNotMatch(JSON.stringify(journal), /Never copied into journal|privacyTestName|Synthetic-Site|session_token|recovery_code/);
  assert.equal(expect(await f.act('export-journal', {family: 'assistant'})).items.length, 1);
  const auditExport = await f.act('export-owner-audit');
  assert.match(auditExport.headers.get('content-disposition'), /Redmont-Admin-Audit/);
  expect(await f.act('review-journal-event', {id: assistant.id}));
  assert.equal(expect(await f.admin('/logging/events?family=assistant&review=reviewed')).items[0].id, assistant.id);
  expect(await f.act('reopen-journal-event', {id: assistant.id}));
  assert.equal(expect(await f.admin('/logging/events?family=assistant&review=open')).items[0].id, assistant.id);
  expect(await f.settings('logging', {logAssistant: false, logFailures: false, journalDays: 14}));
  expect(await f.post('/api/ask', {question: 'Another Bluewater question', noticeVersion: assistantNoticeVersion}, user));
  assert.equal(expect(await f.admin('/logging/events?family=assistant')).items.length, 1);
  const secondLogin = await f.login('journalReader');
  expect(secondLogin);
  const login = expect(await f.admin('/logging/events?family=auth')).items[0];
  assert.equal(login.expires_at - login.occurred_at, 14 * 86_400_000);
  f.db.prepare('UPDATE ra_service_events SET expires_at=1 WHERE id=?').bind(assistant.id).run();
  assert.deepEqual(expect(await f.admin('/logging/events?family=assistant')).items, []);
  assert.equal(expect(await f.act('prune-journal')).affected, 1);
  assert.equal(f.db.prepare('SELECT id FROM ra_service_events WHERE id=?').bind(assistant.id).first(), null);
});

test('service switches gate write aliases and retain public browsing and account security', async t => {
  const f = await fixture(t);
  const user = await f.register('serviceReader');
  const org = await f.org(user);
  const page = await f.page(user, org.id);
  const record = await f.record();
  const date = new Date(Date.now() + 3_600_000).toISOString().slice(0, 16);
  expect(await f.settings('services', {announcement: 'Archive update today', announcementUntil: date,
    registrationsOpen: false, organizationsOpen: false, organizationWritesOpen: false, correctionsOpen: false,
    searchPageSize: 7, rssItems: 1, runnerJobsOpen: false}));
  assert.equal(expect(await f.call('/api/site')).announcement, 'Archive update today');
  assert.equal(expect(await f.call('/api/search?q=bluewater')).limit, 7);
  assert.equal(expect(await f.call('/api/search?q=bluewater&limit=12')).limit, 12);
  assert.equal((expect(await f.call('/feed.xml')).match(/<item>/g) || []).length, 1);
  expect(await f.register('blockedServiceSignup'), 503);
  expect(await f.post('/api/create-organization', {name: 'Gated place'}, user), 503);
  const pageBody = {kind: 'page', organization_id: org.id, title: 'Details', slug: 'details', content: '<p>New content</p>'};
  for (const url of ['/api/documents', '/api/create-page', '/api/organization-page-create', '/api/organizations/id/' + org.id + '/pages',
    '/api/documents/page/' + page.id + '/duplicate', '/api/documents/page/' + page.id + '/restore', '/api/organization-manage']) {
    expect(await f.post(url, pageBody, user), 503);
  }
  expect(await f.call('/api/documents/page/' + page.id + '/details', {method: 'PUT', cookie: accountCookie(user), body: {summary: 'Gated'}}), 503);
  expect(await f.post('/api/documents/record/' + record.id + '/report', {message: 'This should be paused temporarily.'}, user), 503);
  const created = await f.call('/api/code-workspace/projects', {method: 'POST', body: {name: 'runner-gate'},
    cookie: f.ownerCookie});
  const project = expect(created, 201).project;
  expect(await f.call('/api/code-workspace/projects/' + project.id + '/runs', {method: 'POST', body: {},
    cookie: f.ownerCookie}), 503);
  expect(await f.settings('services', {maintenance: true, registrationsOpen: true, organizationsOpen: true, correctionsOpen: true}));
  expect(await f.call('/api/search?q=bluewater'));
  expect(await f.post('/api/ask', {question: 'Bluewater minutes', noticeVersion: assistantNoticeVersion}, user), 503);
  assert.equal(expect(await f.call('/api/ai-access', {cookie: accountCookie(user)})).allowed, false);
  expect(await f.call('/api/ai-history', {method: 'DELETE', body: {}, cookie: accountCookie(user)}));
  expect(await f.login('serviceReader'));
  expect(await f.post('/api/create-organization', {name: 'Maintenance'}, user), 503);
  expect(await f.settings('services', {maintenance: false, announcementUntil: '2000-01-01T00:01', organizationWritesOpen: true}));
  expect(await f.settings('services', {announcementUntil: '2031-02-29T04:00'}), 400);
  assert.equal(expect(await f.call('/api/site')).announcement, '');
  const ready = expect(await f.act('check-readiness'));
  assert.equal(ready.ready, true);
  assert.equal(ready.checks.length, 4);
  const exported = await f.act('export-status');
  assert.match(exported.headers.get('content-disposition'), /Redmont-Service-Status/);
  assert.equal(expect(exported).services.external_runner_jobs, false);
  f.db.prepare('INSERT INTO sessions(user_id,session_token_hash,expires_at) VALUES(?,?,?)').bind(user.body.user.id, 'expired-public-fixture', '2000-01-01T00:00:00Z').run();
  f.db.prepare('INSERT INTO ra_code_sessions(token_hash,expires_at) VALUES(?,?)').bind('expired-owner-fixture', 1).run();
  assert.equal(expect(await f.act('clear-expired-sessions')).affected, 2);
  assert.equal(expect(await f.call('/api/me', {cookie: accountCookie(user)})).authenticated, true);
  expect(await f.admin('/services'));
});

test('2.4 data upgrades without changing existing public accounts, prompt audit, or default product behavior', async t => {
  const f = await fixture(t, true);
  assert.equal(expect(await f.login('returning')).user.id, 45);
  const {settings} = expect(await f.admin('/services'));
  assert.equal(settings.maintenance, false);
  assert.equal(settings.registrationsOpen, true);
  assert.deepEqual(expect(await f.admin('/staffing/directory')).items, []);
  assert.equal(expect(await f.admin('/moderation/accounts?queue=pending')).items.length, 0);
  const audit = expect(await f.act('export-owner-audit')).items;
  assert.ok(audit.some(event => event.action === 'admin.view-prompt' && event.resource_id === 'retained-pointer'));
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM ra_schema_migrations').first().n, migrations.length);
});
