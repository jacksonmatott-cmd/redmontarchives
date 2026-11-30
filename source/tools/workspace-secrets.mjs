import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {digest, hashPassword} from '../src/security.js';
import {createCodeWorkspaceSecret} from '../src/code-crypto.js';

async function promptPassword() {
  if (!process.stdin.isTTY) return readFileSync(0, 'utf8').replace(/\r?\n$/, '');
  const muted = new Writable({write(_chunk, _encoding, done) { done(); }});
  const reader = createInterface({input: process.stdin, output: muted, terminal: true});
  process.stderr.write('Workspace password (input hidden) ');
  try {
    return await reader.question('');
  } finally {
    reader.close();
    process.stderr.write('\n');
  }
}

const command = process.argv[2];
if (command === 'key') {
  console.log(randomBytes(32).toString('hex'));
} else if (command === 'bundle' || command === 'password') {
  const password = await promptPassword();
  if (password.length < 8 || password.length > 256) {
    process.stderr.write('Enter a password of 8–256 characters.\n');
    process.exitCode = 1;
  } else {
    console.log(await (command === 'bundle' ? createCodeWorkspaceSecret(password) : hashPassword(password)));
  }
} else if (command === 'runner') {
  const token = randomBytes(32).toString('base64url');
  console.log('Runner token (keep this private)');
  console.log(token);
  console.log('REDMONT_CODE_RUNNER_HASH');
  console.log(await digest(token));
} else {
  process.stderr.write('Usage: node tools/workspace-secrets.mjs bundle|key|password|runner\n');
  process.exitCode = 1;
}
