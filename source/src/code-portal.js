import {codeAPI, codeHub, codeUI, privateResponse} from './code-pages.js';
import {archiveCSP, archivePermissions} from './response-policy.js';
import {VERSION} from './version.js';
import {controlsAssets, controlsMarkup, controlsPath} from './controls-pages.js';

const styles = typeof __CODE_PORTAL_STYLES__ === 'string' ? __CODE_PORTAL_STYLES__ : '';
const adminApp = typeof __CODE_ADMIN_APP__ === 'string' ? __CODE_ADMIN_APP__ : '';
const adminStyles = typeof __CODE_ADMIN_STYLES__ === 'string' ? __CODE_ADMIN_STYLES__ : '';
const adminPath = codeHub + '/admin';
const applications = [
  {
    id: 'repositories',
    title: 'Repositories',
    description: 'Store, edit, and run your code.',
    href: codeUI
  },
  {
    id: 'homm3',
    title: 'HOMM3 Cloudflare',
    description: 'Open your Heroes III library and saved games.',
    href: codeHub + '/homm3',
    origin: 'https://homm3cf.jacksonmatott.workers.dev',
    isolated: true
  },
  {
    id: 'liteos',
    title: 'LiteOS',
    description: 'Open the desktop, apps, and files.',
    href: codeHub + '/liteos',
    origin: 'https://liteos.jacksonmatott.workers.dev'
  }
];

const signOut = '<button type="button" id="portal-sign-out">Sign out</button>';
const portalScript = `
const button = document.getElementById('portal-sign-out');
const status = document.getElementById('portal-status');
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const response = await fetch('${codeAPI}/logout', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'
    });
    if (!response.ok && response.status !== 401) throw new Error();
    location.replace('/');
  } catch {
    status.textContent = 'Sign-out failed. Try again.';
    button.disabled = false;
  }
});
`;

const visuals = {
  repositories: '<div class="code-graphic"><span></span><span></span><span></span><span></span></div><div class="code-node"></div>',
  homm3: '<div class="game-sun"></div><div class="game-hills"></div><div class="game-castle"><span></span></div>',
  liteos: '<div class="os-window"><span></span><span></span><span></span><span></span></div><div class="os-dock"></div>'
};

function shell(title, body, {frame = false, head = ''} = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="${codeHub}/styles.css?v=${VERSION}">
<script type="module" src="${codeHub}/session.js?v=${VERSION}"></script>
${head}
</head><body class="${frame ? 'frame-shell' : 'portal-shell'}">${body}<p id="portal-status" role="status"></p></body></html>`;
}

function menuPage() {
  return shell('ArcLink Developer Central', `
    <header class="portal-top menu-top">
      <a href="/" class="archive-link"><img src="/logo.svg" width="28" height="28" alt="">Redmont Archives</a>
      <a href="${adminPath}" class="admin-link">Admin tools</a>
      <a href="/moderation" class="admin-link">Staff Operations</a>
      ${signOut}
    </header>
    <main class="portal-main">
      <h1>ArcLink <span>Developer Central</span></h1>
      <nav class="app-grid" aria-label="Developer Central apps">
        ${applications.map(app => `
          <a class="app-card ${app.id}-card" href="${app.href}">
            <div class="app-art" aria-hidden="true">${visuals[app.id]}</div>
            <div class="app-copy">
              <h2>${app.title}</h2><p>${app.description}</p>
              <span class="launch">Open <span aria-hidden="true">→</span></span>
            </div>
          </a>`).join('')}
      </nav>
    </main>`);
}

function framePage(app) {
  const headers = {'Content-Security-Policy': archiveCSP + '; frame-src ' + app.origin};
  const allow = app.isolated ? 'fullscreen; cross-origin-isolated' : 'fullscreen';
  if (app.isolated) {
    headers['Cross-Origin-Opener-Policy'] = 'same-origin';
    headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
    headers['Permissions-Policy'] = archivePermissions + `, cross-origin-isolated=(self "${app.origin}")`;
  }
  const body = shell(app.title + ' | ArcLink Developer Central', `
    <header class="portal-top frame-top">
      <a href="${codeHub}" class="archive-link">← <span>Developer Central</span></a>
      <h1>${app.title}</h1>
      <a href="${app.href}" class="reload-frame" aria-label="Reload ${app.title}">Reload</a>
      ${signOut}
    </header>
    <main class="frame-area">
      <iframe title="${app.title}" src="${app.origin}/arclink-embed" allow="${allow}" allowfullscreen
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-pointer-lock"
        referrerpolicy="no-referrer"></iframe>
    </main>`, {frame: true});
  return privateResponse(body, 'text/html', 200, headers);
}

function adminPage() {
  return shell('Archive Administration | ArcLink Developer Central', `
    <header class="portal-top menu-top">
      <a href="${codeHub}" class="archive-link">← Developer Central</a>
      <a href="${controlsPath}" class="admin-link">Advanced controls</a>
      ${signOut}
    </header>
    <main class="admin-main">
      <h1>Archive Administration</h1>
      <nav id="admin-nav" aria-label="Admin tools">
        <button type="button" data-view="overview" aria-current="page">Overview</button>
        <button type="button" data-view="prompts">AI prompts</button>
        <button type="button" data-view="accounts">Accounts</button>
        <button type="button" data-view="records">Records</button>
        <button type="button" data-view="corrections">Corrections</button>
        <button type="button" data-view="audit">Audit log</button>
      </nav>
      <p id="admin-feedback" role="status"></p>
      <section id="admin-content" aria-label="Admin workspace" aria-busy="true"><p>Opening admin tools…</p></section>
      <dialog id="admin-detail" aria-labelledby="admin-detail-title">
        <div class="detail-heading"><h2 id="admin-detail-title"></h2><form method="dialog"><button>Close</button></form></div>
        <div id="admin-detail-body"></div>
      </dialog>
    </main>`, {head: `
      <link rel="stylesheet" href="${adminPath}/styles.css?v=${VERSION}">
      <script type="module" src="${adminPath}/app.js?v=${VERSION}"></script>`});
}

function advancedPage() {
  return shell('Advanced controls | Archive Administration', `
    <header class="portal-top"><a href="${adminPath}" class="archive-link">← Archive Administration</a>${signOut}</header>
    ${controlsMarkup(true)}`, {head: `
      <link rel="stylesheet" href="${adminPath}/styles.css?v=${VERSION}">
      <link rel="stylesheet" href="${controlsPath}/styles.css?v=${VERSION}">
      <script type="module" src="${controlsPath}/app.js?v=${VERSION}"></script>`});
}

export function developerCentralRoute(path) {
  if (path === codeHub) return privateResponse(menuPage(), 'text/html');
  if (path === codeHub + '/styles.css' && styles) return privateResponse(styles, 'text/css');
  if (path === codeHub + '/session.js') return privateResponse(portalScript, 'text/javascript');
  if (path === adminPath) return privateResponse(adminPage(), 'text/html');
  if (path === adminPath + '/app.js' && adminApp) return privateResponse(adminApp, 'text/javascript');
  if (path === adminPath + '/styles.css' && adminStyles) return privateResponse(adminStyles, 'text/css');
  if (path === controlsPath) return privateResponse(advancedPage(), 'text/html');
  const controlAsset = controlsAssets(path, controlsPath);
  if (controlAsset) return controlAsset;
  const app = applications.find(item => item.origin && item.href === path);
  return app ? framePage(app) : null;
}
