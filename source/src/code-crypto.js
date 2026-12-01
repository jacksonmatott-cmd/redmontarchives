import {digest, fail, hashPassword, token} from './security.js';

const utf8 = new TextEncoder();
const text = new TextDecoder();
const keyPattern = /^[\da-f]{64}$/i;
const hashPattern = /^pbkdf2\$sha256\$100000\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/;

export function codeConfiguration(env) {
  if (!env.DB) return null;
  let key = env.REDMONT_CODE_KEY;
  let passwordHash = env.REDMONT_CODE_PASSWORD_HASH;
  if (env.REDMONT_CODE_WORKSPACE !== undefined) {
    try {
      const secret = JSON.parse(env.REDMONT_CODE_WORKSPACE);
      ({key, passwordHash} = secret);
    } catch {
      return null;
    }
  }
  return typeof key === 'string' && keyPattern.test(key) &&
    typeof passwordHash === 'string' && hashPattern.test(passwordHash) ? {key, passwordHash} : null;
}

export async function createCodeWorkspaceSecret(password) {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)),
    byte => byte.toString(16).padStart(2, '0')).join('');
  return JSON.stringify({key, passwordHash: await hashPassword(password)});
}

export function base64(bytes) {
  if (Uint8Array.prototype.toBase64) return bytes.toBase64();
  let result = '';
  for (let i = 0; i < bytes.length; i += 0x6000) {
    result += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)));
  }
  return result;
}

export function unbase64(value) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value);
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function equal(a, b) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return difference === 0;
}

async function keyDerivation(hex, context) {
  const bytes = Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));
  const root = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  const salt = utf8.encode(context);
  return (info, algorithm, usage) => crypto.subtle.deriveKey(
    {name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(info)}, root, algorithm, false, usage
  );
}

const storageKey = derive => derive('storage', {name: 'AES-GCM', length: 256}, ['encrypt', 'decrypt']);

export async function codeKeys(hex) {
  const derive = await keyDerivation(hex, 'Redmont Archives code workspace v1');
  const [storage, signing] = await Promise.all([
    storageKey(derive),
    derive('signing', {name: 'HMAC', hash: 'SHA-256', length: 256}, ['sign'])
  ]);
  return {storage, signing};
}

export async function assistantKeys(hex) {
  return {storage: await storageKey(await keyDerivation(hex, 'Redmont Archives assistant prompts v1'))};
}

export async function sign(keys, value) {
  return base64(new Uint8Array(await crypto.subtle.sign('HMAC', keys.signing, utf8.encode(value))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function seal(keys, context, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv, additionalData: utf8.encode(context)}, keys.storage, utf8.encode(JSON.stringify(value))
  ));
  return base64(iv) + '.' + base64(data);
}

export async function unseal(keys, context, value) {
  const [iv, data] = value.split('.');
  const bytes = await crypto.subtle.decrypt(
    {name: 'AES-GCM', iv: unbase64(iv), additionalData: utf8.encode(context)}, keys.storage, unbase64(data)
  );
  return JSON.parse(text.decode(bytes));
}

const cookieName = (request, name) =>
  (new URL(request.url).protocol === 'https:' ? '__Host-' : '') + name;

export function readCodeCookie(request, name) {
  const prefix = cookieName(request, name) + '=';
  return (request.headers.get('cookie') || '').split(';')
    .map(part => part.trim()).find(part => part.startsWith(prefix))?.slice(prefix.length) || '';
}

export function codeCookie(request, name, value, seconds) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return cookieName(request, name) + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds + secure;
}

export async function makeEntry(request, keys) {
  const value = (Math.floor(Date.now() / 1000) + 120) + '.' + token();
  return codeCookie(request, 'redmont_code_entry', value + '.' + await sign(keys, 'entry:' + value), 120);
}

export async function canEnter(request, keys) {
  const entry = readCodeCookie(request, 'redmont_code_entry');
  if (!/^\d{10}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(entry)) return false;
  const [expires, nonce, signature] = entry.split('.');
  return Number(expires) >= Date.now() / 1000 &&
    equal(signature, await sign(keys, 'entry:' + expires + '.' + nonce));
}

async function codeSessionHash(request, passwordHash) {
  const raw = readCodeCookie(request, 'redmont_code_session');
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  return sessionDigest(raw, passwordHash);
}

function sessionDigest(raw, passwordHash) {
  return digest(raw + ':' + passwordHash);
}

export async function newCodeSession(request, db, passwordHash) {
  const raw = token();
  const lifetime = 4 * 60 * 60;
  await db.batch([
    db.prepare('DELETE FROM ra_code_sessions WHERE expires_at<=?').bind(Date.now()),
    db.prepare('INSERT INTO ra_code_sessions(token_hash,expires_at) VALUES(?,?)')
      .bind(await sessionDigest(raw, passwordHash), Date.now() + lifetime * 1000)
  ]);
  return codeCookie(request, 'redmont_code_session', raw, lifetime);
}

export async function requireCodeSession(request, db, passwordHash) {
  const hash = await codeSessionHash(request, passwordHash);
  if (!hash || !await db.prepare('SELECT 1 FROM ra_code_sessions WHERE token_hash=? AND expires_at>?')
    .bind(hash, Date.now()).first()) fail(401, 'Open the owner sign-in from the archive to continue.');
  return hash;
}
