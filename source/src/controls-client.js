import {commandGroups, controlSections, journalFamilies, priorityLabels, settingGroups, staffAvailability, staffRoles} from './control-catalog.js';

const desk = document.getElementById('control-desk');
const owner = desk.dataset.mode === 'owner';
const endpoint = desk.dataset.endpoint;
const content = document.getElementById('control-content');
const feedback = document.getElementById('control-feedback');
const modal = document.getElementById('control-dialog');
const modalTitle = document.getElementById('control-title');
const modalBody = document.getElementById('control-dialog-body');
const modalStatus = document.getElementById('control-dialog-status');
const labels = Object.assign({'resolve-correction': 'Resolve correction', 'reopen-correction': 'Reopen correction'}, ...Object.values(commandGroups));
const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});
const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
function date(value) {
  const time = typeof value === 'number' || String(value).includes('T')
    ? new Date(value) : new Date(String(value).replace(' ', 'T') + 'Z');
  return Number.isNaN(time.getTime()) ? 'Date unavailable' : dateFormat.format(time);
}

const confirmations = {
  'decline-signup': 'Decline this signup?',
  'close-account-review': 'Close this review and clear its active note?',
  'hold-organization-page': 'Hide this page from public browsing and search until the hold is released?',
  'release-organization-page': 'Release this page hold? A published page will become public again.',
  'pause-staff': 'Pause this account’s staff permissions?',
  'remove-staff': 'Remove staff access and clear this account’s assignments?',
  'assign-correction': 'Assign this correction and its report to the selected staff account?',
  'prune-journal': 'Delete expired entries from the active service journal?',
  'clear-expired-sessions': 'Clear expired archive and owner sessions?'
};

let section = 'customization';
let pane = 'accounts';
let filters = new URLSearchParams();
let previous = [];
let next = null;
let cursor = '';
let rows = [];
let loadedSettings;
let profile;
let loadTicket = 0;
let detailTicket = 0;
let saving = false;

async function request(path, body) {
  const response = await fetch(endpoint + path, {
    cache: 'no-store', signal: AbortSignal.timeout(25000),
    ...(body ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'This control could not be loaded.');
  return data;
}

function message(text, error = false) {
  const host = modal.open ? modalStatus : feedback;
  host.textContent = text;
  host.dataset.error = String(error);
}

function textInput(name, label, value = '', max = 100, type = 'text', required = false) {
  return `<label><span>${label}</span><input name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}"
    ${type === 'number' ? 'min="1" step="1" data-value="number"' : ''} ${required ? 'required' : ''}></label>`;
}

function selectInput(name, label, options, selected, type = '') {
  return `<label><span>${label}</span><select name="${name}" ${type ? `data-value="${type}"` : ''}>
    ${Object.entries(options).map(([value, text]) => `<option value="${esc(value)}"
      ${String(selected ?? '') === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
}

const hidden = fields => Object.entries(fields).map(([key, value]) =>
  `<input type="hidden" name="${key}" value="${esc(value)}" ${typeof value === 'boolean' ? 'data-value="boolean"' : ''}>`).join('');

function textarea(name, label, max, value = '', required = false) {
  return `<label><span>${label}</span><textarea name="${name}" maxlength="${max}" rows="2" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`;
}

function setting(key, spec, value) {
  const hint = spec.help ? `<small>${esc(spec.help)}</small>` : '';
  if (spec.type === 'boolean') {
    return `<div class="control-field"><label class="control-switch"><input type="checkbox" name="${key}" ${value ? 'checked' : ''}>
      <span>${spec.label}</span></label>${hint}</div>`;
  }
  const input = spec.type === 'choice' ? selectInput(key, spec.label, spec.choices, value)
    : spec.type === 'long' ? textarea(key, spec.label, spec.max, value)
      : spec.type === 'integer' ? `<label><span>${spec.label}</span><input type="number" name="${key}" required data-value="number"
        min="${spec.min}" max="${spec.max}" step="1" value="${esc(value)}"></label>`
        : textInput(key, spec.label, value, spec.max || 16, spec.type === 'datetime' ? 'datetime-local' : 'text');
  return `<div class="control-field">${input}${hint}</div>`;
}

function settingsForm(heading, keys = Object.keys(settingGroups[section]), split = false) {
  const inputs = subset => subset.map(key => setting(key, settingGroups[section][key], loadedSettings.settings[key])).join('');
  return `<form data-settings class="control-box"><h2>${heading}</h2>
    ${split ? `<fieldset><legend>Identity and homepage</legend><div class="control-fields">${inputs(keys.filter(key =>
      !['accent', 'defaultAppearance', 'readingWidth', 'readingScale', 'showLibrary'].includes(key)))}</div></fieldset>
    <fieldset><legend>Reading and navigation</legend><div class="control-fields">${inputs(['accent', 'defaultAppearance', 'readingWidth', 'readingScale', 'showLibrary'])}</div></fieldset>`
    : `<div class="control-fields">${inputs(keys)}</div>`}
    <button class="control-primary" type="submit">Apply settings</button></form>`;
}

function command(action, payload = {}, fields = '', caption = labels[action]) {
  return `<form class="control-command${fields ? ' with-fields' : ''}" data-command="${action}">
    ${hidden(payload)}${fields}<button type="submit" ${Object.hasOwn(confirmations, action) ? 'class="danger"' : ''}>${caption}</button></form>`;
}

function permission(action, id, allowed) {
  return command(action, {id}, selectInput('allowed', labels[action], {true: 'Allowed', false: 'Restricted'}, Boolean(allowed), 'boolean'), 'Save permission');
}

function table(label, columns, data) {
  if (!data.length) return '<p class="control-empty admin-muted">No entries match this view.</p>';
  return `<div class="admin-table" tabindex="0" role="region" aria-label="${label}">
    <table><thead><tr>${columns.map(col => `<th scope="col">${col}</th>`).join('')}</tr></thead>
    <tbody>${data.map(cells => '<tr>' + cells.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('')}</tbody></table></div>`;
}

const label = (value, attention = false) => `<span class="admin-tag${attention ? ' alert' : ''}">${esc(value)}</span>`;
const open = (row, text = 'Manage') => `<button type="button" data-open="${row.id}">${text}</button>`;

function filterForm(fields) {
  return `<form data-filters class="control-filter">${fields}<button>Apply filters</button>
    <button type="button" data-clear>Clear filters</button></form>`;
}

function pager() {
  return `<div class="control-pager">
    <button type="button" data-page="previous" ${previous.length ? '' : 'disabled'}>Previous</button>
    <button type="button" data-page="next" ${next ? '' : 'disabled'}>Next</button></div>`;
}

function accountTable(items) {
  const fields = textInput('q', 'Find by username', filters.get('q'), 80, 'search') +
    selectInput('queue', 'Account queue', {'': 'All accounts', pending: 'Pending signup', declined: 'Declined signup',
      review: 'Open reviews', restricted: 'Restrictions'}, filters.get('queue'));
  return filterForm(fields) + table('Moderation accounts', ['Account', 'Signup', 'Review', 'Restrictions', 'Tools'],
    items.map(row => [
      `<strong>${esc(row.username)}</strong><small>#${row.id}</small>`, label(row.signup, row.signup !== 'approved'),
      row.review_note ? label('Open') : '—',
      [row.creation_blocked && 'Organizations', row.publishing_blocked && 'Publishing', row.corrections_blocked && 'Corrections'].filter(Boolean).join(' · ') || '—',
      row.owner ? 'Archive owner' : open(row)
    ]));
}

function correctionsTable(items) {
  const fields = selectInput('status', 'Report status', {'': 'All reports', open: 'Open', resolved: 'Resolved'}, filters.get('status')) +
    selectInput('priority', 'Priority', {'': 'Any priority', ...priorityLabels}, filters.get('priority')) +
    selectInput('ownerReview', 'Owner review', {'': 'All reports', '1': 'Owner review requested'}, filters.get('ownerReview'));
  return filterForm(fields) + table('Correction queue', ['Report', 'Priority', 'Status', 'Assigned to', 'Tools'],
    items.map(row => [
      `<strong>Correction #${row.id}</strong><small>${row.kind === 'page' ? 'Organization page' : 'Main record'} #${row.document_id}</small>`,
      label(priorityLabels[row.priority], row.priority === 3),
      label(row.status) + (row.owner_review ? ' ' + label('Owner review', true) : ''),
      esc(row.assignee || 'Unassigned'), open(row, 'Review')
    ]));
}

function pageTable(items) {
  return filterForm(textInput('q', 'Find by page or organization', filters.get('q'), 200, 'search') +
    selectInput('held', 'Hold status', {'': 'All pages', '1': 'On hold'}, filters.get('held'))) +
    table('Organization pages', ['Page', 'Organization', 'Publishing', 'Hold', 'Tools'], items.map(row => [
      `<strong>${esc(row.title)}</strong><small>#${row.id}</small>`, esc(row.organization), label(row.status),
      row.held_at ? label('On hold', true) : '—', open(row)
    ]));
}

function journalTable(items) {
  const families = owner ? journalFamilies : Object.fromEntries(profile.families.map(key => [key, journalFamilies[key]]));
  const fields = selectInput('family', 'Event family', {'': 'All available events', ...families}, filters.get('family')) +
    selectInput('review', 'Review state', {'': 'All events', open: 'Open', reviewed: 'Reviewed'}, filters.get('review'));
  return filterForm(fields) + table('Service journal', ['Event', 'Account', 'Status', 'Time', 'Review'], items.map(row => [
    `<strong>${esc(journalFamilies[row.family])}</strong><small>${esc(row.event.replaceAll('-', ' '))}</small>
      <small>Request ${esc(row.request_id)}</small>`, esc(row.username || '—'), label(row.status, row.status >= 500),
    esc(date(row.occurred_at)), owner ? command(row.reviewed_at ? 'reopen-journal-event' : 'review-journal-event', {id: row.id})
      : row.reviewed_at ? 'Reviewed' : 'Open'
  ]));
}

function staffTable(items) {
  const fields = textInput('q', 'Find staff by username', filters.get('q'), 80, 'search') +
    selectInput('state', 'Access state', {'': 'All staff', active: 'Active', paused: 'Paused', removed: 'Removed'}, filters.get('state'));
  return filterForm(fields) + table('Staff directory', ['Account', 'Role', 'Access', 'Availability', 'Open work', 'Tools'],
    items.map(row => [
      `<strong>${esc(row.username)}</strong><small>#${row.id}${row.title ? ' · ' + esc(row.title) : ''}</small>`,
      esc(staffRoles[row.role]), label(row.account_active ? row.state : 'Account restricted', row.state !== 'active' || !row.account_active),
      esc(staffAvailability[row.availability]), row.workload, row.state === 'removed' ? 'Add again to restore access' : open(row)
    ]));
}

function serviceStatus(report) {
  return `<section class="control-box"><h2>${report.ready ? 'Readiness checks passed' : 'Readiness review needed'}</h2>
    <p class="admin-muted">Version ${esc(report.version)} · ${esc(date(report.checked_at))}</p>
    <ul class="control-checks">${report.checks.map(check => '<li>' + esc(check.label) + ' ' + label(check.ready ? 'Ready' : 'Review', !check.ready) + '</li>').join('')}</ul></section>`;
}

function journalTools() {
  const exports = command('export-journal', Object.fromEntries(filters));
  return `<div class="control-toolbar">${owner || profile.staff.may_export ? exports : ''}
    ${owner ? command('export-owner-audit') + command('prune-journal') : ''}</div>`;
}

function viewPath() {
  if (!owner) return profile.reviews ? '/corrections' : '/events';
  if (section === 'moderation') return '/moderation/' + pane;
  if (section === 'logging') return '/logging/events';
  if (section === 'staffing') return '/staffing/directory';
  return '';
}

function render() {
  if (!owner) {
    const staff = profile.staff;
    content.innerHTML = `<div class="control-box"><h2>${esc(staff.title || staffRoles[staff.role])}</h2>
      <p class="admin-muted">${esc(staff.username)} · ${esc(staffAvailability[staff.availability])}</p>
      ${profile.bulletin ? `<p class="control-note">${esc(profile.bulletin)}</p>` : ''}</div>
      ${staff.role === 'operations' ? '<div class="control-toolbar"><button type="button" data-staff-readiness>Run readiness check</button></div><div id="control-readiness"></div>' : ''}
      <section class="control-box"><h2>${profile.reviews ? 'Assigned corrections' : 'Service journal'}</h2>
      ${profile.reviews ? correctionsTable(rows) : journalTools() + journalTable(rows)}${pager()}</section>`;
    return;
  }
  if (section === 'customization') {
    content.innerHTML = settingsForm('Site presentation', undefined, true);
  } else if (section === 'moderation') {
    const panes = {accounts: 'Accounts', corrections: 'Corrections', pages: 'Page holds'};
    const renderer = {accounts: accountTable, corrections: correctionsTable, pages: pageTable}[pane];
    content.innerHTML = settingsForm('Signup review') + `<section class="control-box">
      <nav class="control-subnav" aria-label="Moderation views">${Object.entries(panes).map(([key, text]) =>
        `<button type="button" data-pane="${key}" ${key === pane ? 'aria-current="page"' : ''}>${text}</button>`).join('')}</nav>
      ${renderer(rows)}${pager()}</section>`;
  } else if (section === 'logging') {
    content.innerHTML = settingsForm('Journal capture and retention') + `<section class="control-box"><h2>Service journal</h2>
      ${journalTools()}${journalTable(rows)}${pager()}</section>`;
  } else if (section === 'staffing') {
    const add = command('add-staff', {}, textInput('username', 'Existing archive username', '', 80, 'text', true) +
      selectInput('role', 'Staff role', staffRoles, 'moderator'));
    content.innerHTML = `<div class="control-split">${settingsForm('Staff bulletin')}<section class="control-box"><h2>Staff access</h2>${add}</section></div>
      <section class="control-box"><h2>Staff directory</h2>${staffTable(rows)}${pager()}</section>`;
  } else {
    content.innerHTML = settingsForm('Public availability and defaults') + `<section class="control-box"><h2>Diagnostics</h2>
      <div class="control-toolbar">${command('check-readiness')}${command('export-status')}${command('clear-expired-sessions')}</div></section>
      <div id="control-readiness" aria-live="polite"></div>`;
  }
}

async function load() {
  const ticket = ++loadTicket;
  content.setAttribute('aria-busy', 'true');
  try {
    const query = new URLSearchParams(filters);
    if (cursor) query.set('before', cursor);
    const path = viewPath();
    const [settings, page] = await Promise.all([
      owner ? request('/' + section) : null,
      path ? request(path + '?' + query) : {items: [], next: null}
    ]);
    if (ticket !== loadTicket) return;
    loadedSettings = settings;
    rows = page.items;
    next = page.next;
    if (!rows.length && previous.length) {
      cursor = previous.pop();
      return load();
    }
    render();
  } catch (error) {
    if (ticket !== loadTicket) return;
    content.innerHTML = '<button type="button" data-retry>Retry</button>';
    message(error.message, true);
  } finally {
    if (ticket === loadTicket) content.setAttribute('aria-busy', 'false');
  }
}

function changeView() {
  if (modal.open) modal.close();
  cursor = '';
  previous = [];
  rows = [];
  content.innerHTML = '<p>Loading…</p>';
  message('');
  load();
}

function accountDetail(row) {
  const approval = row.signup === 'approved' ? '' : command('approve-signup', {id: row.id}) +
    (row.signup === 'pending' ? command('decline-signup', {id: row.id}) : '');
  return `<p class="admin-muted">Account #${row.id} · ${esc(row.signup)}</p><div class="control-toolbar">${approval}</div>
    ${row.review_note ? `<p class="control-note">${esc(row.review_note)}</p>${command('close-account-review', {id: row.id})}`
      : command('open-account-review', {id: row.id}, textarea('note', 'Reason for review', 500, '', true))}
    <div class="control-operations">
      ${permission('organization-creation-permission', row.id, !row.creation_blocked)}
      ${permission('page-publishing-permission', row.id, !row.publishing_blocked)}
      ${permission('correction-submission-permission', row.id, !row.corrections_blocked)}
    </div>`;
}

function correctionCommands({report: row, notes}) {
  const actor = profile?.staff;
  const id = row.id;
  const priority = owner || actor.role === 'moderator'
    ? command('correction-priority', {id}, selectInput('value', 'Priority', priorityLabels, row.priority, 'number')) : '';
  const ownerReview = row.owner_review
    ? owner ? command('correction-owner-review', {id, value: false}, '', 'Clear owner-review request') : '<p class="admin-muted">Owner review requested</p>'
    : command('correction-owner-review', {id, value: true});
  const canHold = actor?.may_hold && row.page_exists;
  const hold = canHold && !row.page_held && row.status === 'open'
    ? command('hold-organization-page', {id: row.document_id, correction: id}, textarea('note', 'Hold reason', 500, '', true)) : '';
  const release = canHold && row.hold_correction_id === id
    ? command('release-organization-page', {id: row.document_id, correction: id}) : '';
  const resolution = !owner && actor.may_resolve ? command(row.status === 'open' ? 'resolve-correction' : 'reopen-correction', {id}) : '';
  const assignment = owner && row.status === 'open' ? command('assign-correction', {correction: id},
    textInput('id', 'Available staff account ID', '', 16, 'number', true)) : '';
  return `<p class="admin-muted">Reported by ${esc(row.reporter)} · ${esc(date(row.created_at))}${row.assignee ? ' · Assigned to ' + esc(row.assignee) : ''}</p>
    <p class="control-note">${esc(row.message)}</p><div class="control-toolbar">${ownerReview}${resolution}${release}
    ${owner && row.assigned_user_id ? command('unassign-correction', {correction: id}) : ''}</div>
    <div class="control-operations">${priority}${assignment}${hold}</div>
    ${command('add-correction-note', {id}, textarea('note', 'Internal note', 800, '', true))}
    ${notes.length ? `<h3>Review notes</h3><ul class="control-notes">${notes.map(note => `<li><strong>${esc(note.username || 'Owner')}</strong>
      <small>${esc(date(note.occurred_at))}</small><p class="control-note">${esc(note.note)}</p></li>`).join('')}</ul>` : ''}`;
}

function staffDetail(row) {
  const id = row.id;
  const canReview = ['moderator', 'editorial'].includes(row.role);
  const assign = canReview && row.state === 'active' && row.availability === 'available' && row.account_active
    ? command('assign-correction', {id}, textInput('correction', 'Open correction ID', '', 16, 'number', true)) : '';
  return `<p class="admin-muted">Account #${id} · ${esc(staffRoles[row.role])} · ${esc(row.state)}</p>
    <div class="control-toolbar">${command(row.state === 'active' ? 'pause-staff' : 'restore-staff', {id})}${command('remove-staff', {id})}</div>
    <div class="control-operations">
      ${command('change-staff-role', {id}, selectInput('role', 'Role', staffRoles, row.role))}
      ${command('set-staff-title', {id}, textInput('title', 'Display title', row.title, 64))}
      ${command('set-staff-availability', {id}, selectInput('value', 'Availability', staffAvailability, row.availability))}
      ${row.role === 'moderator' ? permission('staff-resolution-permission', id, row.may_resolve) + permission('staff-hold-permission', id, row.may_hold) : ''}
      ${!canReview ? permission('staff-export-permission', id, row.may_export) : ''}
      ${assign}
    </div>`;
}

async function openRow(row) {
  const ticket = ++detailTicket;
  modalStatus.textContent = '';
  modalTitle.textContent = row.username || row.title || 'Correction #' + row.id;
  modalBody.textContent = 'Opening…';
  modal.showModal();
  try {
    if (!owner || (section === 'moderation' && pane === 'corrections')) {
      const data = await request((owner ? '/moderation' : '') + '/correction?id=' + row.id);
      if (modal.open && ticket === detailTicket) modalBody.innerHTML = correctionCommands(data);
    } else if (section === 'staffing') modalBody.innerHTML = staffDetail(row);
    else if (pane === 'accounts') modalBody.innerHTML = accountDetail(row);
    else modalBody.innerHTML = `<p class="admin-muted">${esc(row.organization)} · Page #${row.id} · ${esc(row.status)}</p>
      ${row.held_at ? `<p class="control-note">${esc(row.reason)}</p>${command('release-organization-page', {id: row.id})}`
        : command('hold-organization-page', {id: row.id}, textarea('note', 'Hold reason', 500, '', true))}`;
  } catch (error) {
    if (modal.open && ticket === detailTicket) message(error.message, true);
  }
}

function formValues(form) {
  return Object.fromEntries([...form.elements].filter(field => field.name).map(field => [
    field.name, field.type === 'checkbox' ? field.checked : field.dataset.value === 'number' ? Number(field.value)
      : field.dataset.value === 'boolean' ? field.value === 'true' : field.value
  ]));
}

const files = {'export-journal': 'Redmont-Service-Journal.json', 'export-owner-audit': 'Redmont-Admin-Audit.json',
  'export-status': 'Redmont-Service-Status.json'};
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function submit(form, button) {
  if (saving) return;
  const action = form.dataset.command;
  if (confirmations[action] && !confirm(confirmations[action])) return;
  const fields = formValues(form);
  if ('settings' in form.dataset && section === 'services' && fields.maintenance && !loadedSettings.settings.maintenance &&
      !confirm('Pause public submissions and archive edits for maintenance?')) return;
  saving = true;
  if (button) button.disabled = true;
  message('');
  try {
    const data = action ? await request('/action', {...fields, action}) : await request('/settings', {
      group: section, revision: loadedSettings.revision, patch: fields
    });
    if (files[action]) {
      download(files[action], data);
      message(data.limited ? 'Exported the newest 1,000 matching entries.' : 'Export downloaded.');
      return;
    }
    if (action === 'check-readiness') {
      document.getElementById('control-readiness').innerHTML = serviceStatus(data);
      message('Readiness check completed.');
      return;
    }
    if (modal.open) modal.close();
    message(action === 'prune-journal' || action === 'clear-expired-sessions'
      ? data.affected + ' expired entries cleared.' : data.affected ? 'Changes saved.' : 'Settings are already current.');
    await load();
  } catch (error) {
    message(error.message, true);
  } finally {
    saving = false;
    if (button) button.disabled = false;
  }
}

desk.addEventListener('submit', event => {
  const form = event.target;
  if (form.method === 'dialog') return;
  event.preventDefault();
  if (saving) return;
  if ('filters' in form.dataset) {
    filters = new URLSearchParams([...new FormData(form)].filter(([, value]) => value !== ''));
    changeView();
  } else submit(form, event.submitter);
});

desk.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || saving) return;
  const {section: tab, pane: subtab, open: id, page} = button.dataset;
  if (tab) {
    section = tab;
    pane = 'accounts';
    filters = new URLSearchParams();
    history.replaceState(null, '', '#' + tab);
    markTab();
    changeView();
  } else if (subtab || 'clear' in button.dataset) {
    if (subtab) pane = subtab;
    filters = new URLSearchParams();
    changeView();
  } else if (id) {
    const row = rows.find(item => String(item.id) === id);
    if (row) openRow(row);
  } else if (page && content.getAttribute('aria-busy') === 'false') {
    if (page === 'next') { previous.push(cursor); cursor = next; }
    else cursor = previous.pop();
    load();
  } else if ('retry' in button.dataset) {
    message('');
    start();
  } else if ('staffReadiness' in button.dataset) {
    button.disabled = true;
    try {
      document.getElementById('control-readiness').innerHTML = serviceStatus(await request('/readiness'));
    } catch (error) {
      message(error.message, true);
    } finally {
      button.disabled = false;
    }
  }
});

function markTab() {
  for (const button of desk.querySelectorAll('[data-section]')) {
    if (button.dataset.section === section) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

modal.addEventListener('close', () => { if (!modal.open) modalBody.replaceChildren(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

async function start() {
  try {
    if (owner) {
      const direct = location.hash.slice(1);
      if (Object.hasOwn(controlSections, direct)) section = direct;
      markTab();
    } else profile = await request('/profile');
    await load();
  } catch (error) {
    content.innerHTML = '<button type="button" data-retry>Retry</button>';
    content.setAttribute('aria-busy', 'false');
    message(error.message, true);
  }
}

start();
