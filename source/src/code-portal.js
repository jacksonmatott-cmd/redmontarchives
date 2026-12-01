import {codeAPI, codeHub, codeUI, privateResponse} from './code-pages.js';
import {archiveCSP, archivePermissions} from './response-policy.js';
import {VERSION} from './version.js';

const styles = typeof __CODE_PORTAL_STYLES__ === 'string' ? __CODE_PORTAL_STYLES__ : '';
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

function shell(title, body, frame = false) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="${codeHub}/styles.css?v=${VERSION}">
<script type="module" src="${codeHub}/session.js?v=${VERSION}"></script>
</head><body class="${frame ? 'frame-shell' : 'portal-shell'}">${body}<p id="portal-status" role="status"></p></body></html>`;
}

function menuPage() {
  return shell('ArcLink Developer Central', `
    <header class="portal-top">
      <a href="/" class="archive-link"><img src="/logo.svg" width="28" height="28" alt="">Redmont Archives</a>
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
    </main>`, true);
  return privateResponse(body, 'text/html', 200, headers);
}

export function developerCentralRoute(path) {
  if (path === codeHub) return privateResponse(menuPage(), 'text/html');
  if (path === codeHub + '/styles.css' && styles) return privateResponse(styles, 'text/css');
  if (path === codeHub + '/session.js') return privateResponse(portalScript, 'text/javascript');
  const app = applications.find(item => item.origin && item.href === path);
  return app ? framePage(app) : null;
}
