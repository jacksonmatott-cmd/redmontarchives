import {zipSync} from 'fflate';
import languages from '../runner/languages.json' with {type: 'json'};
import {base64, unbase64} from './code-crypto.js';
import {codeAPI, codeUI} from './code-pages.js';

const $ = id => document.getElementById(id);
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});
const maxFileBytes = 512 * 1024;
const initialSample = 'let total = 0\nrepeat 3\n  set total = total + 2\nend\nprint "Total: " + total\n';
const editor = $('source-code');
const projectSelect = $('repositories');
const languageSelect = $('language');
const dialog = $('dialog');

let project = null;
let activeFile = null;
let runner = {configured: false, online: false};
let busy = false;
let dirty = false;
let worker = null;
let runId = 0;
let runActive = false;
let onDialogSubmit = null;

async function request(path, method = 'GET', body) {
  const response = await fetch(codeAPI + path, {
    method,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
    ...(body === undefined ? {} : {
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body)
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request failed.');
  return data;
}

function status(message, error = false) {
  const element = $('status');
  element.textContent = message;
  element.classList.toggle('error', error);
}

function work(action) {
  return async event => {
    event?.preventDefault();
    if (busy) return;
    busy = true;
    editor.readOnly = true;
    try {
      await action(event);
    } catch (error) {
      status(error.message || 'The workspace could not finish this action.', true);
    } finally {
      editor.readOnly = false;
      busy = false;
    }
  };
}

function shouldLeave() {
  return !dirty || confirm('Discard the unsaved edits to this file?');
}

function setDirty(value) {
  dirty = value;
  $('save-file').disabled = !value;
}

window.addEventListener('beforeunload', event => {
  if (dirty) event.preventDefault();
});
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});

const projectPath = () => '/projects/' + project.id;
const filePath = file => projectPath() + '/files/' + file.id;

function sizes(bytes) {
  return bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB';
}

function download(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function stopWatchingRun() {
  worker?.terminate();
  worker = null;
  runId++;
  runActive = false;
  $('stop').hidden = true;
  $('run').disabled = false;
}

function updateLineNumbers() {
  const count = editor.value.split('\n').length;
  $('line-numbers').textContent = Array.from({length: count}, (_, index) => index + 1).join('\n');
  $('line-numbers').scrollTop = editor.scrollTop;
}

function showFile(file) {
  stopWatchingRun();
  activeFile = file ? {...file} : null;
  setDirty(false);
  $('file-view').hidden = !file;
  $('empty').hidden = Boolean(file);
  $('active-file').textContent = file ? file.path : '';
  $('output').textContent = '';
  $('run-status').textContent = '';
  $('stdin').value = '';
  $('include-files').checked = false;
  $('revision-message').value = '';
  editor.value = '';
  updateLineNumbers();
  if (!file) {
    $('empty').querySelector('h2').textContent = project ? 'Select a file' : 'Open a repository';
    $('empty').querySelector('p').textContent = project
      ? 'Open a saved file, add a new file, or upload your project.' : 'Choose a repository or create one to start.';
    renderFiles();
    return;
  }

  $('file-title').textContent = file.path.split('/').at(-1);
  $('file-meta').textContent = 'Revision ' + file.version + ' · ' + sizes(file.bytes);
  const raw = unbase64(file.content);
  let source = null;
  try {
    if (!raw.includes(0)) source = decoder.decode(raw);
  } catch {
    // Non-UTF-8 content stays in its original binary form.
  }
  $('code-editor').hidden = source === null;
  $('save-form').hidden = source === null;
  $('runner').hidden = source === null;
  $('binary').hidden = source !== null;
  if (source !== null) {
    editor.value = source;
    activeFile.lineEnding = source.includes('\r\n') && !/(?<!\r)\n/.test(source) ? '\r\n' : '\n';
    const extension = file.path.split('.').at(-1).toLowerCase();
    languageSelect.value = Object.entries(languages).find(([, value]) => value.ext.includes(extension))?.[0] || '';
    updateRunnerLabel();
    updateLineNumbers();
  }
  renderFiles();
}

function renderFiles() {
  const list = $('files');
  list.replaceChildren();
  const files = [...(project?.files || [])].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of files) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'file-link';
    button.setAttribute('aria-pressed', String(activeFile?.id === file.id));
    const glyph = document.createElement('span');
    glyph.className = 'file-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = '‹›';
    const label = document.createElement('span');
    label.textContent = file.path;
    button.title = file.path;
    button.append(glyph, label);
    button.onclick = work(async () => {
      if (activeFile?.id === file.id || !shouldLeave()) return;
      const result = await request(filePath(file));
      showFile(result.file);
      status('');
    });
    row.append(button);
    list.append(row);
  }
}

function renderProject() {
  $('active-repo').textContent = project?.name || 'Repositories';
  $('repo-description').textContent = project?.description || '';
  $('repo-description').hidden = !project?.description;
  $('repo-tools').hidden = !project;
  projectSelect.value = project?.id || '';
  showFile(null);
}

async function refreshProjects(wanted) {
  const result = await request('/projects');
  runner = result.runner;
  projectSelect.replaceChildren(new Option('Select a repository', ''),
    ...result.projects.map(item => new Option(item.name, item.id)));
  const selected = wanted ?? result.projects[0]?.id;
  project = selected ? (await request('/projects/' + selected)).project : null;
  renderProject();
}

function openDialog(title, label, fields, action) {
  $('dialog-title').textContent = title;
  $('dialog-confirm').textContent = label;
  $('dialog-confirm').hidden = !action;
  $('dialog-cancel').textContent = action ? 'Cancel' : 'Close';
  $('dialog-error').textContent = '';
  $('dialog-content').replaceChildren(...fields);
  onDialogSubmit = action;
  dialog.showModal();
}

function field(label, name, options = {}) {
  const element = document.createElement('label');
  element.textContent = label;
  const input = document.createElement('input');
  Object.assign(input, {name, type: 'text', ...options});
  element.append(input);
  return element;
}

$('dialog-cancel').onclick = () => dialog.close();
$('dialog-form').onsubmit = async event => {
  event.preventDefault();
  if (!onDialogSubmit || busy) return;
  busy = true;
  $('dialog-confirm').disabled = true;
  try {
    await onDialogSubmit(Object.fromEntries(new FormData(event.currentTarget)));
    dialog.close();
  } catch (error) {
    $('dialog-error').textContent = error.message;
  } finally {
    $('dialog-confirm').disabled = false;
    busy = false;
  }
};

$('new-repo').onclick = () => {
  if (!shouldLeave()) return;
  openDialog('New repository', 'Create repository', [
    field('Name', 'name', {required: true, maxLength: 80, placeholder: 'first-project'}),
    field('Description', 'description', {maxLength: 500, placeholder: 'Optional'})
  ], async fields => {
    const {project: created} = await request('/projects', 'POST', fields);
    await refreshProjects(created.id);
    status('Repository created.');
  });
};

projectSelect.onchange = work(async () => {
  const selected = projectSelect.value;
  projectSelect.value = project?.id || '';
  if (!shouldLeave()) return;
  project = selected ? (await request('/projects/' + selected)).project : null;
  renderProject();
  status('');
});

function remember({file, version}) {
  project.files = [...project.files.filter(item => item.id !== file.id), file];
  project.version = version;
}

async function save(path, content, baseVersion, message) {
  const saved = await request(projectPath() + '/files', 'POST', {path, content, baseVersion, message});
  remember(saved);
  return saved.file;
}

$('new-file').onclick = () => {
  if (!project || !shouldLeave()) return;
  openDialog('New file', 'Create file', [
    field('Repository path', 'path', {required: true, maxLength: 220, placeholder: 'src/main.py',
      value: project.files.length ? '' : 'main.rms'})
  ], async ({path}) => {
    const content = base64(encoder.encode(path.endsWith('.rms') ? initialSample : ''));
    const file = await save(path, content, 0, 'Add file');
    showFile({...file, content});
    status('File created.');
  });
};

editor.addEventListener('input', () => {
  setDirty(true);
  updateLineNumbers();
});
editor.addEventListener('scroll', () => $('line-numbers').scrollTop = editor.scrollTop);
editor.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    $('save-form').requestSubmit();
  }
});

function sourceBytes() {
  const text = activeFile?.lineEnding === '\r\n' ? editor.value.replaceAll('\n', '\r\n') : editor.value;
  const bytes = encoder.encode(text);
  if (bytes.length > maxFileBytes) throw new Error('Files can be up to 512 KiB.');
  return bytes;
}

$('save-form').onsubmit = work(async () => {
  if (!dirty || !activeFile) return;
  const originalText = editor.value;
  const content = base64(sourceBytes());
  const saveButton = $('save-file');
  saveButton.disabled = true;
  try {
    const file = await save(activeFile.path, content, activeFile.version, $('revision-message').value);
    Object.assign(activeFile, file, {content});
    $('file-meta').textContent = 'Revision ' + file.version + ' · ' + sizes(file.bytes);
    $('revision-message').value = '';
    setDirty(editor.value !== originalText);
    renderFiles();
    status('Revision ' + file.version + ' saved.');
  } finally {
    saveButton.disabled = !dirty;
  }
});

async function upload(files) {
  if (!project || !files.length) return;
  const named = files.map(file => ({file, path: file.webkitRelativePath || file.name}));
  const existing = named.filter(({path}) => project.files.some(file => file.path === path)).length;
  if (existing && !confirm('Replace existing files and save their previous revisions?')) return;
  let saved = 0;
  const errors = [];
  for (const {file, path} of named) {
    try {
      if (file.size > maxFileBytes) throw new Error('This file exceeds 512 KiB.');
      const old = project.files.find(item => item.path === path);
      if (old?.id === activeFile?.id && old && dirty) throw new Error('Save or discard the open edits first.');
      const content = base64(new Uint8Array(await file.arrayBuffer()));
      const entry = await save(path, content, old?.version || 0, 'Upload ' + (old ? 'new revision' : 'file'));
      if (entry.id === activeFile?.id) showFile({...entry, content});
      saved++;
    } catch (error) {
      errors.push(path + ' · ' + error.message);
    }
  }
  renderFiles();
  status(saved + ' of ' + files.length + ' files uploaded.' + (errors.length ? ' ' + errors.slice(0, 3).join(' ') : ''),
    Boolean(errors.length));
}

$('upload').onclick = () => $('uploads').click();
$('upload-folder').onclick = () => $('folder').click();
for (const id of ['uploads', 'folder']) {
  $(id).onchange = work(async event => {
    const files = Array.from(event.currentTarget.files);
    event.currentTarget.value = '';
    await upload(files);
  });
}

$('download-file').onclick = work(async () => {
  download(activeFile.path.split('/').at(-1), dirty ? sourceBytes() : unbase64(activeFile.content));
});

$('export-repo').onclick = work(async () => {
  const contents = Object.create(null);
  status('Preparing a ZIP of saved files…');
  for (const entry of project.files) {
    const {file} = await request(filePath(entry) + '?version=' + entry.version);
    contents[file.path] = unbase64(file.content);
  }
  download(project.name + '.zip', zipSync(contents, {level: 0}), 'application/zip');
  status('ZIP downloaded.');
});

$('history').onclick = work(async () => {
  const {revisions} = await request(filePath(activeFile) + '/history');
  const entries = document.createElement('ul');
  entries.className = 'history-list';
  for (const revision of revisions) {
    const row = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = 'Revision ' + revision.version + ' · ' + revision.message;
    const date = document.createElement('small');
    date.textContent = dateFormat.format(revision.updatedAt);
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'quiet';
    restore.textContent = 'Restore';
    restore.disabled = activeFile.version === revision.version;
    restore.onclick = work(async () => {
      if (!shouldLeave()) return;
      const {file} = await request(filePath(activeFile) + '?version=' + revision.version);
      const saved = await save(activeFile.path, file.content, activeFile.version, 'Restore revision ' + revision.version);
      showFile({...saved, content: file.content});
      dialog.close();
      status('Revision restored as a new save.');
    });
    row.append(text, date, restore);
    entries.append(row);
  }
  openDialog('File history', '', [entries], null);
});

$('delete-file').onclick = work(async () => {
  if (!confirm('Delete ' + activeFile.path + ' and its saved revisions?')) return;
  const result = await request(filePath(activeFile), 'DELETE', {version: activeFile.version});
  project.files = project.files.filter(file => file.id !== activeFile.id);
  project.version = result.version;
  showFile(null);
  status('File deleted.');
});

$('delete-repo').onclick = () => {
  openDialog('Delete repository', 'Delete repository', [
    field('Enter ' + project.name + ' to delete its files and revisions', 'name', {required: true})
  ], async ({name}) => {
    if (name !== project.name) throw new Error('The repository name did not match.');
    await request(projectPath(), 'DELETE', {version: project.version});
    await refreshProjects();
    status('Repository deleted.');
  });
};

$('logout').onclick = work(async () => {
  if (!shouldLeave()) return;
  await request('/logout', 'POST', {});
  setDirty(false);
  stopWatchingRun();
  location.replace('/');
});

function updateRunnerLabel() {
  const resource = languages[languageSelect.value];
  $('include-label').hidden = !resource?.run;
  $('script-help').hidden = languageSelect.value !== 'redmont';
  if (!resource) {
    $('runner-status').textContent = '';
    return;
  }
  const local = resource.browser && (!resource.run || !$('include-files').checked);
  $('runner-status').textContent = local ? 'Browser sandbox' : runner.online ? 'Runner connected' : 'Runner offline';
}

languageSelect.replaceChildren(new Option('Select language', ''),
  ...Object.entries(languages).sort((a, b) => a[1].name.localeCompare(b[1].name))
    .map(([id, value]) => new Option(value.name, id)));
languageSelect.onchange = () => {
  $('include-files').checked = false;
  updateRunnerLabel();
};
$('include-files').onchange = updateRunnerLabel;

function showResult(result) {
  $('output').textContent = result.output || '(No output)';
  $('run-status').textContent = result.timedOut ? 'Time limit reached' : 'Exit ' + result.exitCode;
  if (result.truncated) $('run-status').textContent += ' · Output truncated';
}

function runBrowser(language, source, path, stdin) {
  worker = new Worker(codeUI + '/runtime.js', {type: 'module'});
  const instance = worker;
  const deadline = setTimeout(() => {
    instance.terminate();
    if (worker === instance) {
      showResult({output: 'Execution timed out.', timedOut: true});
      stopWatchingRun();
    }
  }, 8_000);
  worker.onmessage = event => {
    clearTimeout(deadline);
    if (worker !== instance) return;
    showResult(event.data);
    stopWatchingRun();
  };
  worker.onerror = () => {
    clearTimeout(deadline);
    if (worker !== instance) return;
    showResult({output: 'The browser sandbox could not start.', exitCode: 1});
    stopWatchingRun();
  };
  $('stop').hidden = false;
  worker.postMessage({language, source, path, stdin});
}

async function runRemote(projectUrl, body, currentRun) {
  runner = await request('/runner-status');
  updateRunnerLabel();
  if (!runner.online) throw new Error('Connect the repository runner to use this language.');
  const job = await request(projectUrl + '/runs', 'POST', body);
  const started = Date.now();
  while (currentRun === runId && Date.now() - started < 205_000) {
    const run = await request(projectUrl + '/runs/' + job.id);
    if (currentRun !== runId) return;
    if (run.result) {
      showResult(run.result);
      return;
    }
    $('run-status').textContent = run.state === 'running' ? 'Running…' : 'Queued…';
    await new Promise(resolve => setTimeout(resolve, 1_350));
  }
  if (currentRun === runId) throw new Error('The runner did not return a result before the run expired.');
}

$('run-form').onsubmit = async event => {
  event.preventDefault();
  if (runActive || busy || !activeFile) return;
  const language = languageSelect.value;
  const runtime = languages[language];
  if (!runtime) return status('Choose a language to run.', true);
  const includeFiles = $('include-files').checked;
  const stdin = $('stdin').value;
  const currentRun = ++runId;
  runActive = true;
  $('run').disabled = true;
  $('output').textContent = '';
  $('run-status').textContent = 'Starting…';
  status('');
  try {
    const content = sourceBytes();
    if (runtime.browser && (!runtime.run || !includeFiles)) {
      runBrowser(language, editor.value, activeFile.path, stdin);
      return;
    }
    await runRemote(projectPath(), {
      language, stdin, includeFiles, fileId: activeFile.id, baseVersion: activeFile.version,
      ...(dirty ? {content: base64(content)} : {})
    }, currentRun);
  } catch (error) {
    if (currentRun === runId) showResult({output: error.message, exitCode: 1});
  }
  if (currentRun === runId) stopWatchingRun();
};

$('stop').onclick = () => {
  stopWatchingRun();
  $('run-status').textContent = 'Stopped';
};

refreshProjects().catch(error => status(error.message, true));
