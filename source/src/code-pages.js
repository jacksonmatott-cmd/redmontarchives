import {VERSION} from './version.js';

export const codeUI = '/code-workspace';
export const codeHub = codeUI + '/central';
export const codeAPI = '/api/code-workspace';
const privateHeaders = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer'
};

export function privateResponse(body, type = 'text/plain', status = 200, extra = {}) {
  return new Response(body, {status, headers: {...privateHeaders, 'Content-Type': type + '; charset=utf-8', ...extra}});
}

export function codeNotFound() {
  return privateResponse('Page not found.', 'text/plain', 404);
}

export const loginScript = `
const form = document.querySelector('form');
const error = document.getElementById('login-error');
form.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = form.querySelector('button');
  if (submit.disabled) return;
  const fields = new FormData(form);
  submit.disabled = true;
  error.textContent = '';
  try {
    const response = await fetch('${codeAPI}/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: fields.get('username'), password: fields.get('password')})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    form.reset();
    location.replace('${codeHub}');
  } catch (failure) {
    error.textContent = failure.message || 'Unable to sign in. Try again.';
    submit.disabled = false;
    form.elements.password.select();
  }
});
`;

export function codePage(signIn) {
  const title = signIn ? 'Owner sign-in' : 'Code workspace';
  const style = signIn ? '/styles.css' : codeUI + '/ui.css';
  const script = codeUI + (signIn ? '/sign-in.js' : '/app.js');
  const body = signIn ? `
    <main class="container section">
      <div class="auth-card">
        <a class="brand" href="/"><img src="/logo.svg" width="38" height="38" alt="">Redmont Archives</a>
        <h1>Owner sign-in</h1>
        <p>ArcLink Developer Central</p>
        <form>
          <label>Username<input name="username" autocomplete="username" required maxlength="30"></label>
          <label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label>
          <p id="login-error" role="alert"></p>
          <button class="primary" type="submit">Sign in</button>
        </form>
      </div>
    </main>` : `
    <a class="skip" href="#workspace">Skip to workspace</a>
    <header class="top">
      <a href="${codeHub}" class="brand"><img src="/logo.svg" width="32" height="32" alt="">ArcLink <span>Developer Central</span></a>
      <span class="product">Code workspace</span>
      <button id="logout" class="quiet" type="button">Sign out</button>
    </header>
    <main id="workspace" class="layout" tabindex="-1">
      <aside class="sidebar" aria-label="Repositories and files">
        <div class="side-heading"><h1>Repositories</h1><button id="new-repo" type="button">New</button></div>
        <label class="sr-only" for="repositories">Select repository</label>
        <select id="repositories"><option value="">Select a repository</option></select>
        <p id="repo-description" class="muted small" hidden></p>
        <div id="repo-tools" hidden>
          <div class="side-heading"><h2>Files</h2><button id="new-file" class="quiet" type="button">New file</button></div>
          <div class="tools">
            <button id="upload" class="quiet" type="button">Upload files</button>
            <button id="upload-folder" class="quiet" type="button">Upload folder</button>
            <input id="uploads" type="file" multiple hidden>
            <input id="folder" type="file" webkitdirectory multiple hidden>
          </div>
          <ul id="files" class="file-list" aria-label="Repository files"></ul>
          <div class="tools repo-actions">
            <button id="export-repo" class="quiet" type="button">Download ZIP</button>
            <button id="delete-repo" class="quiet danger" type="button">Delete repository</button>
          </div>
        </div>
      </aside>
      <section class="content" aria-label="Editor and runner">
        <div class="breadcrumb"><span id="active-repo">Repositories</span><span id="active-file"></span></div>
        <div id="status" role="status" aria-live="polite"></div>
        <div id="empty" class="empty"><h2>Open a repository</h2><p>Choose a repository or create one to start.</p></div>
        <div id="file-view" hidden>
          <div class="file-toolbar">
            <div>
              <h2 id="file-title"></h2>
              <p id="file-meta" class="muted small"></p>
            </div>
            <div class="tools">
              <button id="download-file" class="quiet" type="button">Download</button>
              <button id="history" class="quiet" type="button">History</button>
              <button id="delete-file" class="quiet danger" type="button">Delete</button>
            </div>
          </div>
          <label class="sr-only" for="source-code">Source code</label>
          <div id="code-editor" class="editor">
            <pre id="line-numbers" aria-hidden="true">1</pre>
            <textarea id="source-code" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off"></textarea>
          </div>
          <p id="binary" class="binary" hidden>Download this file to open it.</p>
          <form id="save-form" class="save-row">
            <label class="sr-only" for="revision-message">Revision message</label>
            <input id="revision-message" maxlength="160" placeholder="Revision message (optional)">
            <button id="save-file" type="submit">Save revision</button>
          </form>
          <section id="runner" class="runner" aria-label="Run code" hidden>
            <div class="side-heading"><h2>Run code</h2><span id="runner-status" class="muted small"></span></div>
            <form id="run-form">
              <div class="run-options">
                <label>Language<select id="language"></select></label>
                <label id="include-label" class="check"><input id="include-files" type="checkbox"> Include repository files</label>
                <button id="run" type="submit">Run</button>
                <button id="stop" class="quiet" type="button" hidden>Stop</button>
              </div>
              <details><summary>Standard input</summary><label class="sr-only" for="stdin">Standard input</label><textarea id="stdin" rows="3" maxlength="16384"></textarea></details>
            </form>
            <div class="console-heading"><h3>Output</h3><span id="run-status" class="small"></span></div>
            <pre id="output" tabindex="0" aria-label="Program output"></pre>
            <details id="script-help" hidden>
              <summary>Redmont Script example</summary>
              <pre>let total = 0
repeat 3
  set total = total + 2
end
if total &gt; 5
  print "Total: " + total
else
  print "Too low"
end</pre>
              <p class="small">Use &lt; and &gt;, ==, !=, and, or, arithmetic, print, and input(). Comments start with #.</p>
            </details>
          </section>
        </div>
      </section>
    </main>
    <dialog id="dialog" aria-labelledby="dialog-title"><form id="dialog-form">
      <h2 id="dialog-title"></h2><div id="dialog-content"></div>
      <p id="dialog-error" role="alert"></p>
      <div class="dialog-actions"><button id="dialog-cancel" class="quiet" type="button">Cancel</button>
      <button id="dialog-confirm" type="submit">Save</button></div>
    </form></dialog>`;
  return privateResponse(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title} | Redmont Archives</title><link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="${style}?v=${VERSION}">
<script type="module" src="${script}?v=${VERSION}"></script></head><body>${body}</body></html>`, 'text/html');
}
