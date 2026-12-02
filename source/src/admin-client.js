import {promptHistoryDays, promptResultLabels} from './assistant-policy.js';

const endpoint = '/api/code-workspace/admin';
const nav = document.getElementById('admin-nav');
const panel = document.getElementById('admin-content');
const feedback = document.getElementById('admin-feedback');
const detail = document.getElementById('admin-detail');
const detailTitle = document.getElementById('admin-detail-title');
const detailBody = document.getElementById('admin-detail-body');
const dateFormatter = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});
const number = new Intl.NumberFormat();

let view = 'overview';
let filters = new URLSearchParams();
let items = [];
let page = 0;
let cursors = [''];
let loadVersion = 0;
let detailVersion = 0;
let saving = false;

const actions = {
  'pause-assistant': {label: 'Pause assistant', confirm: 'Pause assistant questions for all accounts?'},
  'resume-assistant': {label: 'Resume assistant'},
  'use-archive-excerpts': {label: 'Use excerpts only'},
  'enable-provider': {label: 'Enable Groq responses'},
  'delete-expired-prompts': {label: 'Clear expired prompts', result: 'expired prompts removed'},
  'delete-prompt': {label: 'Delete prompt', confirm: 'Permanently remove this question from Redmont’s active history?', result: 'prompts removed'},
  'clear-account-prompts': {label: 'Clear prompt history', confirm: 'Permanently remove this account’s questions from Redmont’s active history?', result: 'prompts removed'},
  'revoke-sessions': {label: 'Revoke sessions', confirm: 'Sign this account out on all devices?', result: 'sessions revoked'},
  'suspend-account': {label: 'Suspend account', confirm: 'Suspend this account and revoke its archive sessions?'},
  'restore-account': {label: 'Restore account access'},
  'block-assistant': {label: 'Block assistant access'},
  'allow-assistant': {label: 'Allow assistant access'},
  'resolve-correction': {label: 'Resolve correction'},
  'reopen-correction': {label: 'Reopen correction'},
  'publish-record': {label: 'Publish record', confirm: 'Publish this draft to the public archive?'},
  'unpublish-record': {label: 'Unpublish record', confirm: 'Return this published record to draft?'},
  'trash-record': {label: 'Move to trash', confirm: 'Move this record to the archive trash?'},
  'restore-record': {label: 'Restore as draft'}
};

const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
function date(value) {
  const time = typeof value === 'number' || String(value).includes('T')
    ? new Date(value) : new Date(String(value).replace(' ', 'T') + 'Z');
  return Number.isNaN(time.getTime()) ? 'Date unavailable' : dateFormatter.format(time);
}
const tag = (label, alert = false) => `<span class="admin-tag${alert ? ' alert' : ''}">${esc(label)}</span>`;

function message(text, error = false) {
  feedback.textContent = text;
  feedback.dataset.error = String(error);
}

async function request(path, action) {
  const response = await fetch(endpoint + path, {
    cache: 'no-store', signal: AbortSignal.timeout(25000),
    ...(action ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(action)} : {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The admin request failed.');
  return data;
}

function actionButton(action, id = '', version = '') {
  const spec = actions[action];
  return `<button type="button" data-action="${action}" data-id="${esc(id)}" data-version="${esc(version)}"
    ${spec.confirm ? 'class="danger"' : ''}>${esc(spec.label)}</button>`;
}

const detailButton = (label, id) => `<button type="button" data-open="${esc(id)}">${label}</button>`;

function searchField(key, label, max) {
  return `<label>${label}<input type="search" name="${key}" value="${esc(filters.get(key))}" maxlength="${max}"></label>`;
}

function selectField(key, label, options) {
  const selected = filters.get(key) || '';
  return `<label>${label}<select name="${key}">${Object.entries(options).map(([value, text]) =>
    `<option value="${esc(value)}" ${selected === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
}

function filterForm(fields) {
  return `<form class="admin-filters">${fields}<button type="submit">Apply filters</button>
    <button type="button" data-reset>Clear filters</button></form>`;
}

function table(label, columns, rows) {
  if (!rows.length) return '<p class="admin-muted admin-section">No entries match this view.</p>';
  return `<div class="admin-table" role="region" aria-label="${label}" tabindex="0">
    <table><thead><tr>${columns.map(column => `<th scope="col">${column}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('')}
    </tbody></table></div>`;
}

function overview(data) {
  const stats = [['Accounts', data.accounts], ['Suspended accounts', data.suspended],
    ['Retained AI prompts', data.prompts], ['Open corrections', data.open_corrections]];
  const mode = data.excerpts_only || !data.provider_configured ? 'Published excerpts only' : 'Groq responses enabled';
  return `<dl class="admin-stats">${stats.map(([label, value]) =>
    `<div><dt>${label}</dt><dd>${number.format(value)}</dd></div>`).join('')}</dl>
    <section class="admin-section">
      <h2>Assistant controls</h2><p>${tag(data.paused ? 'Paused' : 'Accepting questions', data.paused)} · ${mode}</p>
      <div class="admin-actions">
        ${actionButton(data.paused ? 'resume-assistant' : 'pause-assistant')}
        ${actionButton(data.excerpts_only ? 'enable-provider' : 'use-archive-excerpts')}
      </div>
      ${data.provider_configured ? '' : '<p class="admin-muted">Groq responses require a configured provider key.</p>'}
    </section>
    <section class="admin-section">
      <h2>Prompt retention</h2>
      <p class="admin-muted">${promptHistoryDays} days in active history · ${number.format(data.expired)} expired entries awaiting cleanup</p>
      ${actionButton('delete-expired-prompts')}
    </section>`;
}

function prompts(rows) {
  const user = filters.get('user');
  const author = user
    ? `<input type="hidden" name="user" value="${esc(user)}"><span class="admin-tag">Account #${esc(user)}</span>`
    : searchField('username', 'Account username', 80);
  return filterForm(author + selectField('result', 'Result', {'': 'All results', ...promptResultLabels})) +
    table('AI prompt history', ['Submitted', 'Account', 'Scope', 'Result', 'Question'], rows.map(row => [
      esc(date(row.submitted_at)), '<strong>' + esc(row.username) + '</strong><small>#' + row.user_id + '</small>',
      esc(row.organization || 'Archive'), tag(promptResultLabels[row.result], row.result === 'failed'),
      detailButton('View prompt', row.id)
    ]));
}

function accounts(rows) {
  return filterForm(searchField('q', 'Find by username', 80)) +
    table('Archive accounts', ['Account', 'Account access', 'Assistant', 'Active sessions', 'Prompts', 'Tools'],
      rows.map(row => [
        '<strong>' + esc(row.username) + '</strong><small>#' + row.id + (row.owner ? ' · Owner' : '') + '</small>',
        tag(row.suspended ? 'Suspended' : 'Active', row.suspended),
        tag(row.assistant_blocked ? 'Blocked' : 'Allowed', row.assistant_blocked),
        number.format(row.sessions), number.format(row.prompts), detailButton('Manage', row.id)
      ]));
}

function records(rows) {
  return filterForm(searchField('q', 'Find by title', 200) + selectField('status', 'Record status',
    {'': 'All statuses', draft: 'Draft', published: 'Published', deleted: 'Trash'})) +
    table('Main archive records', ['Record', 'Status', 'Updated', 'Tools'], rows.map(row => [
      '<strong>' + esc(row.title) + '</strong><small>' + esc(row.category) + ' · Revision ' + row.version + '</small>',
      recordTag(row.status), esc(date(row.updated_at)), detailButton('Review', row.id)
    ]));
}

const recordTag = value => tag(({draft: 'Draft', published: 'Published', deleted: 'In trash'})[value], value === 'deleted');

function corrections(rows) {
  return filterForm(selectField('status', 'Report status', {'': 'All reports', open: 'Open', resolved: 'Resolved'})) +
    table('Correction reports', ['Report', 'Submitted by', 'Status', 'Tools'], rows.map(row => [
      `<strong>${row.kind === 'record' ? 'Archive record' : 'Organization page'} #${row.document_id}</strong>
      <details><summary>Read report</summary><p class="message">${esc(row.message)}</p></details>`,
      '<strong>' + esc(row.username) + '</strong><small>' + esc(date(row.created_at)) + '</small>',
      tag(row.status === 'open' ? 'Open' : 'Resolved'),
      actionButton(row.status === 'open' ? 'resolve-correction' : 'reopen-correction', row.id)
    ]));
}

function audit(rows) {
  const names = {'admin.view-prompt': 'Viewed prompt', 'admin.change-setting': 'Changed setting',
    'session.sign_in': 'Owner signed in', 'session.sign_out': 'Owner signed out'};
  return table('Admin audit events', ['Time', 'Actor', 'Action', 'Target'], rows.map(row => [
    esc(date(row.occurred_at)),
    esc(row.actor || 'Owner'),
    esc(names[row.action] || actions[row.action.replace(/^admin\./, '')]?.label ||
      row.action.replace(/^admin\./, '').replaceAll('-', ' ').replace(/^./, char => char.toUpperCase())),
    row.resource_id ? '<code>' + esc(row.resource_id) + '</code>' : '—'
  ]));
}

const renderers = {prompts, accounts, records, corrections, audit};

async function load() {
  const ticket = ++loadVersion;
  panel.setAttribute('aria-busy', 'true');
  const query = new URLSearchParams(filters);
  if (cursors[page]) query.set('before', cursors[page]);
  try {
    const data = await request('/' + view + '?' + query);
    if (ticket !== loadVersion) return;
    if (view === 'overview') {
      panel.innerHTML = overview(data);
      return;
    }
    items = view === 'prompts' ? data.prompts : data.items;
    if (!items.length && page > 0) {
      page--;
      return load();
    }
    cursors[page + 1] = data.next;
    panel.innerHTML = renderers[view](items) + `<div class="admin-pages" aria-label="Page controls">
      <button type="button" data-page="previous" ${page === 0 ? 'disabled' : ''}>Previous</button>
      <button type="button" data-page="next" ${data.next ? '' : 'disabled'}>Next</button></div>`;
  } catch (error) {
    if (ticket !== loadVersion) return;
    panel.innerHTML = '<button type="button" data-reload>Try again</button>';
    message(error.message, true);
  } finally {
    if (ticket === loadVersion) panel.setAttribute('aria-busy', 'false');
  }
}

function selectView(name, query = new URLSearchParams()) {
  if (detail.open) detail.close();
  view = name;
  filters = query;
  cursors = [''];
  page = 0;
  items = [];
  for (const button of nav.querySelectorAll('[data-view]')) {
    if (button.dataset.view === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  message('');
  panel.innerHTML = '<p>Loading…</p>';
  load();
}

function accountDetail(row) {
  detailTitle.textContent = row.username;
  detailBody.innerHTML = `<p class="admin-muted">Account #${row.id}</p>
    <p>${number.format(row.sessions)} active sessions · ${number.format(row.prompts)} retained prompts</p>
    <div class="admin-actions">
      <button type="button" data-user="${row.id}">View AI prompts</button>
      ${actionButton('revoke-sessions', row.id)}
      ${row.owner ? '' : actionButton(row.suspended ? 'restore-account' : 'suspend-account', row.id)}
      ${actionButton(row.assistant_blocked ? 'allow-assistant' : 'block-assistant', row.id)}
      ${actionButton('clear-account-prompts', row.id)}
    </div>`;
}

async function openDetail(row) {
  const ticket = ++detailVersion;
  detailTitle.textContent = view === 'records' ? row.title : 'AI prompt';
  detailBody.textContent = 'Loading…';
  detail.showModal();
  if (view === 'accounts') {
    accountDetail(row);
    return;
  }
  const record = view === 'records';
  try {
    const data = await request('/' + view + '/' + encodeURIComponent(row.id));
    if (!detail.open || ticket !== detailVersion) return;
    const publish = row.status === 'draft' ? 'publish-record' : 'unpublish-record';
    const buttons = record ? row.status === 'deleted' ? actionButton('restore-record', row.id, row.version)
      : actionButton(publish, row.id, row.version) + actionButton('trash-record', row.id, row.version)
      : actionButton('delete-prompt', row.id);
    const context = record ? recordTag(row.status) + ' · Revision ' + row.version
      : esc(row.username) + ' · Account #' + row.user_id + ' · ' + esc(date(row.submitted_at));
    detailBody.innerHTML = `<p class="admin-muted">${context}</p><pre class="detail-text" tabindex="0"></pre>
      <div class="admin-actions">${buttons}</div>`;
    detailBody.querySelector('pre').textContent = record ? data.text : data.question;
    if (record && data.version !== row.version) {
      detailBody.querySelector('.admin-actions').textContent = 'This record changed. Close this view and reload the record list.';
    }
  } catch (error) {
    if (detail.open && ticket === detailVersion) detailBody.textContent = error.message;
  }
}

async function perform(button) {
  if (saving) return;
  const {action, id, version} = button.dataset;
  const spec = actions[action];
  if (spec.confirm && !confirm(spec.confirm)) return;
  saving = button.disabled = true;
  message('');
  try {
    const result = await request('/action', {action, id, version});
    if (detail.open) detail.close();
    message(spec.result ? number.format(result.affected) + ' ' + spec.result + '.' : 'Changes saved.');
    await load();
  } catch (error) {
    if (detail.open) {
      detailBody.querySelector('[role="alert"]')?.remove();
      const errorNotice = document.createElement('p');
      errorNotice.setAttribute('role', 'alert');
      errorNotice.textContent = error.message;
      detailBody.append(errorNotice);
    } else message(error.message, true);
  } finally {
    saving = false;
    button.disabled = false;
  }
}

nav.addEventListener('click', event => {
  const button = event.target.closest('button[data-view]');
  if (button) selectView(button.dataset.view);
});
panel.addEventListener('submit', event => {
  event.preventDefault();
  selectView(view, new URLSearchParams(new FormData(event.target)));
});
panel.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if ('reset' in button.dataset) selectView(view);
  if ('reload' in button.dataset) { message(''); load(); }
  if (button.dataset.page) {
    if (panel.getAttribute('aria-busy') === 'true') return;
    page += button.dataset.page === 'next' ? 1 : -1;
    load();
  }
  if (button.dataset.open) {
    const row = items.find(item => String(item.id) === button.dataset.open);
    if (row) openDetail(row);
  }
  if (button.dataset.action) perform(button);
});
detail.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.user) selectView('prompts', new URLSearchParams({user: button.dataset.user}));
  if (button.dataset.action) perform(button);
});
detail.addEventListener('close', () => { if (!detail.open) detailBody.replaceChildren(); });
load();
