import {digest, fail, token} from './security.js';

const utf8 = new TextEncoder();
const text = new TextDecoder();
const keyPattern = /^[\da-f]{64}$/i;
const hashPattern = /^pbkdf2\$sha256\$100000\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/;

export function codeConfigured(env) {
  return Boolean(env.DB && keyPattern.test(env.REDMONT_CODE_KEY || '') &&
    hashPattern.test(env.REDMONT_CODE_PASSWORD_HASH || ''));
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

export async function codeKeys(hex) {
  const bytes = Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));
  const root = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  const salt = utf8.encode('Redmont Archives code workspace v1');
  const derived = (info, algorithm, usage) => crypto.subtle.deriveKey(
    {name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(info)}, root, algorithm, false, usage
  );
  const [storage, signing] = await Promise.all([
    derived('storage', {name: 'AES-GCM', length: 256}, ['encrypt', 'decrypt']),
    derived('signing', {name: 'HMAC', hash: 'SHA-256', length: 256}, ['sign'])
  ]);
  return {storage, signing};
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

export async function codeSessionHash(request, env) {
  const raw = readCodeCookie(request, 'redmont_code_session');
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  return sessionDigest(raw, env);
}

function sessionDigest(raw, env) {
  return digest(raw + ':' + env.REDMONT_CODE_PASSWORD_HASH);
}

export async function newCodeSession(request, env) {
  const raw = token();
  const lifetime = 4 * 60 * 60;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ra_code_sessions WHERE expires_at<=?').bind(Date.now()),
    env.DB.prepare('INSERT INTO ra_code_sessions(token_hash,expires_at) VALUES(?,?)')
      .bind(await sessionDigest(raw, env), Date.now() + lifetime * 1000)
  ]);
  return codeCookie(request, 'redmont_code_session', raw, lifetime);
}

export async function requireCodeSession(request, env) {
  const hash = await codeSessionHash(request, env);
  if (!hash || !await env.DB.prepare('SELECT 1 FROM ra_code_sessions WHERE token_hash=? AND expires_at>?')
    .bind(hash, Date.now()).first()) fail(401, 'Open the owner sign-in from the archive to continue.');
  return hash;
}
