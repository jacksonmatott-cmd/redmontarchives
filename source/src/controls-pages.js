import {codeAPI, codeHub, codeNotFound, privateResponse} from './code-pages.js';
import {unbase64} from './code-crypto.js';
import {controlSections} from './control-catalog.js';
import {ensureDatabase} from './schema.js';
import {currentUser} from './security.js';
import {activeStaff} from './staff-controls.js';
import {VERSION} from './version.js';

const script = typeof __CONTROL_APP__ === 'string' ? __CONTROL_APP__ : '';
const styles = typeof __CONTROL_STYLES__ === 'string' ? __CONTROL_STYLES__ : '';
const portalStyles = typeof __CODE_PORTAL_STYLES__ === 'string' ? __CODE_PORTAL_STYLES__ : '';
const adminStyles = typeof __CODE_ADMIN_STYLES__ === 'string' ? __CODE_ADMIN_STYLES__ : '';
export const controlsPath = codeHub + '/admin/controls';
const staffPath = '/staff';

export function controlsMarkup(owner) {
  return `<main class="admin-main controls-main" id="control-desk"
    data-mode="${owner ? 'owner' : 'staff'}" data-endpoint="${owner ? codeAPI + '/admin/controls' : '/api/staff'}">
    <h1>${owner ? 'Advanced controls' : 'Staff desk'}</h1><p><a href="/moderation">Open Staff Operations: logbook, leave and shifts</a></p>
    ${owner ? `<nav id="control-nav" aria-label="Control sections">${Object.entries(controlSections).map(([key, title]) =>
      `<button type="button" data-section="${key}">${title}</button>`).join('')}</nav>` : ''}
    <p id="control-feedback" role="status"></p>
    <section id="control-content" aria-busy="true" aria-label="Controls"><p>Opening workspace…</p></section>
    <dialog id="control-dialog" aria-labelledby="control-title">
      <header class="detail-heading"><h2 id="control-title"></h2><form method="dialog"><button>Close</button></form></header>
      <p id="control-dialog-status" role="alert"></p><div id="control-dialog-body"></div>
    </dialog>
  </main>`;
}

export function controlsAssets(path, root, staff = false) {
  if (path === root + '/app.js' && script) {
    const source = new Blob([unbase64(script)]).stream().pipeThrough(new DecompressionStream('gzip'));
    return privateResponse(source, 'text/javascript');
  }
  if (path === root + '/styles.css' && styles) return privateResponse(staff ? portalStyles + adminStyles + styles : styles, 'text/css');
  return null;
}

export function isStaffDeskPage(path) {
  return [staffPath, staffPath + '/app.js', staffPath + '/styles.css'].includes(path);
}

export async function staffDeskPage(request, env, path) {
  if (!env.DB || !['GET', 'HEAD'].includes(request.method)) return codeNotFound();
  try {
    const db = env.DB;
    await ensureDatabase(db);
    if (!await activeStaff(db, await currentUser(request, db))) return codeNotFound();
    if (path !== staffPath) return controlsAssets(path, staffPath, true) || codeNotFound();
    return privateResponse(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
      <title>Staff desk | Redmont Archives</title><link rel="icon" href="/favicon.svg">
      <link rel="stylesheet" href="/staff/styles.css?v=${VERSION}">
      <script type="module" src="/staff/app.js?v=${VERSION}"></script></head><body class="portal-shell">
      <header class="portal-top"><a href="/account" class="archive-link">← Archive account</a></header>
      ${controlsMarkup(false)}</body></html>`, 'text/html');
  } catch (error) {
    console.error('Staff page unavailable:', error.name);
    return codeNotFound();
  }
}
