import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chromium = playwright.chromium || playwright.default.chromium;
import {unzipSync} from 'fflate';
import {createCodeWorkspaceSecret} from '../src/code-crypto.js';

const password = process.env.REDMONT_TEST_PASSWORD || 'Workspace-test-only-1!';
const remoteURL = process.env.REDMONT_TEST_URL;
let local;
const scratch = await mkdtemp(join(tmpdir(), 'redmont-workspace-'));
if (!remoteURL) {
  process.env.PORT = '8791';
  process.env.REDMONT_LOCAL_DB = join(scratch, 'archive.sqlite');
  process.env.REDMONT_CODE_WORKSPACE = await createCodeWorkspaceSecret(password);
  local = await import('../tools/local-server.mjs');
}
const base = remoteURL || 'http://127.0.0.1:8791';
const browser = await chromium.launch(process.env.REDMONT_CHROMIUM
  ? {executablePath: process.env.REDMONT_CHROMIUM, args: ['--no-sandbox', '--disable-dev-shm-usage']}
  : {});
const page = await browser.newPage({viewport: {width: 1366, height: 920}});
const errors = [];
page.on('pageerror', error => errors.push(error.message));

try {
  await page.goto(base);
  assert.equal((await page.request.get(base + '/code-workspace/app.js')).status(), 404);
  assert.equal((await page.request.get(base + '/code-workspace/runtime.js')).status(), 404);
  assert.equal(await page.getByRole('link', {name: 'Code workspace'}).count(), 0);
  for (const key of ['0', '1', '1', '3', '1', '4']) await page.keyboard.press(key);
  assert.equal(page.url(), base + '/');
  for (const key of ['Numpad0', 'Numpad1', 'X', 'Numpad1', 'Numpad3', 'Numpad1', 'Numpad4']) {
    await page.keyboard.press(key);
  }
  assert.equal(page.url(), base + '/');
  for (const key of ['Numpad0', 'Numpad1', 'Numpad1', 'Numpad3', 'Numpad1', 'Numpad4']) await page.keyboard.press(key);
  await page.getByRole('heading', {name: 'Owner sign-in'}).waitFor();
  await page.getByLabel('Username', {exact: true}).fill('kaelzvx');
  await page.getByLabel('Password', {exact: true}).fill(password);
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByRole('heading', {name: 'ArcLink Developer Central'}).waitFor();
  assert.equal(await page.getByRole('navigation', {name: 'Developer Central apps'}).getByRole('link').count(),3);
  await page.getByRole('link', {name: /Repositories/}).click();
  await page.getByRole('heading', {name: 'Repositories'}).waitFor();
  assert.equal((await page.request.get(base + '/code-workspace/runtime.js')).status(), 200);

  await page.getByRole('button', {name: 'New', exact: true}).click();
  await page.getByLabel('Name', {exact: true}).fill('example-' + Date.now());
  await page.getByRole('button', {name: 'Create repository'}).click();
  await page.getByRole('button', {name: 'New file', exact: true}).click();
  await page.getByRole('button', {name: 'Create file', exact: true}).click();
  await page.getByRole('heading', {name: 'main.rms', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Run', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('output').textContent.includes('Total: 6'));

  const editor = page.getByLabel('Source code', {exact: true});
  await editor.fill('print "Updated"');
  await page.getByLabel('Revision message', {exact: true}).fill('Update output');
  await page.getByRole('button', {name: 'Save revision', exact: true}).click();
  await page.getByText('Revision 2 saved.', {exact: true}).waitFor();
  await page.getByRole('button', {name: 'History', exact: true}).click();
  await page.locator('#dialog li').filter({hasText: 'Revision 1'}).getByRole('button', {name: 'Restore'}).click();
  await page.getByText('Revision restored as a new save.', {exact: true}).waitFor();
  assert.match(await editor.inputValue(), /repeat 3/);

  const binary = Buffer.from([255, 0, 1, 164]);
  await page.locator('#uploads').setInputFiles([
    {name: 'data.bin', mimeType: 'application/octet-stream', buffer: binary},
    {name: 'main.js', mimeType: 'text/javascript', buffer: Buffer.from('console.log("Sandbox", 4 + 5, typeof fetch)')},
    {name: 'main.ts', mimeType: 'text/plain', buffer: Buffer.from('const x: number = 8; console.log(x * 2)')}
  ]);
  await page.getByText('3 of 3 files uploaded.', {exact: true}).waitFor();
  await page.getByRole('button', {name: 'main.js'}).click();
  await page.getByRole('button', {name: 'Run', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('output').textContent.includes('Sandbox 9 undefined'));
  await page.getByRole('button', {name: 'main.ts'}).click();
  await page.getByRole('button', {name: 'Run', exact: true}).click();
  await page.waitForFunction(() => document.getElementById('output').textContent.trim() === '16');
  await page.getByRole('button', {name: 'main.js'}).click();
  await page.getByRole('heading', {name: 'main.js', exact: true}).waitFor();
  await editor.fill('while (true) {}');
  await page.getByRole('button', {name: 'Run', exact: true}).click();
  await page.getByText('Time limit reached', {exact: true}).waitFor();

  page.once('dialog', event => event.accept());
  await page.getByRole('button', {name: 'data.bin'}).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download ZIP', exact: true}).click();
  const zip = unzipSync(await readFile(await (await download).path()));
  assert.deepEqual(Buffer.from(zip['data.bin']), binary);
  assert.match(Buffer.from(zip['main.rms']).toString(), /Total: /);

  await page.setViewportSize({width: 390, height: 844});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.getByRole('button', {name: 'Sign out', exact: true}).click();
  await page.waitForURL(base + '/');
  assert.equal((await page.request.get(base + '/code-workspace/app.js')).status(), 404);
  assert.deepEqual(errors, []);
  console.log('Browser verification passed for the shortcut, sign-in, uploads, revisions, ZIP export, runtime and sign-out.');
} catch (error) {
  console.error('Workspace state', await page.locator('#status, #run-status, #output').allTextContents());
  throw error;
} finally {
  await browser.close();
  if (local) {
    await new Promise(resolve => local.server.close(resolve));
    local.db.close();
  }
  await rm(scratch, {recursive: true, force: true});
}
