import {createCodeWorkspaceSecret} from '../src/code-crypto.js';

const form = document.getElementById('setup');
const password = document.getElementById('password');
const secret = document.getElementById('secret-value');
const status = document.getElementById('status');
const generate = document.getElementById('generate');
const copy = document.getElementById('copy');

form.addEventListener('submit', async event => {
  event.preventDefault();
  generate.disabled = true;
  status.textContent = '';
  try {
    secret.value = await createCodeWorkspaceSecret(password.value);
    password.value = '';
    form.hidden = true;
    document.getElementById('result').hidden = false;
    copy.focus();
  } catch {
    status.textContent = 'Open this downloaded file in a current browser and try again.';
  } finally {
    generate.disabled = false;
  }
});

copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(secret.value);
    status.textContent = 'Copied. Paste the value into the Cloudflare secret field.';
  } catch {
    secret.focus();
    secret.select();
    status.textContent = 'The value is selected. Press Ctrl+C to copy it.';
  }
});
