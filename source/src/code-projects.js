import {fail} from './security.js';
import {base64, unbase64, seal, sign, unseal} from './code-crypto.js';

export const maxFileBytes = 512 * 1024;
export const maxProjectBytes = 10 * 1024 * 1024;
const maxProjects = 24;
const maxFiles = 120;
const maxRevisions = 12;
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uniqueError = /UNIQUE constraint failed/i;

export function codeAudit(db, action, resource = null) {
  return db.prepare('INSERT INTO ra_code_audit(action,resource_id,occurred_at) VALUES(?,?,?)')
    .bind(action, resource, Date.now());
}

function safePath(value) {
  if (typeof value !== 'string' || !value.length || value.length > 220 || /[\\<>:"|?*\x00-\x1f\x7f]/.test(value)) {
    fail(400, 'Use a repository-relative path, such as src/main.py.');
  }
  const normalized = value.normalize('NFC');
  const segments = normalized.split('/');
  if (segments.some(piece => !piece || piece === '.' || piece === '..' || /[. ]$/.test(piece) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(piece))) {
    fail(400, 'Choose a valid file or folder name.');
  }
  return normalized;
}

function confirmVersion(version) {
  if (!Number.isSafeInteger(version) || version < 0) fail(400, 'A valid file revision is required.');
}

const labelContext = id => 'repo:' + id + ':label';
const manifestContext = (id, version) => 'repo:' + id + ':files:' + version;
const fileContext = (id, file, version) => 'repo:' + id + ':file:' + file + ':' + version;

export async function listProjects(db, keys) {
  const rows = (await db.prepare('SELECT id,label,updated_at FROM ra_code_projects ORDER BY updated_at DESC').all()).results;
  return Promise.all(rows.map(async row => ({
    id: row.id, ...await unseal(keys, labelContext(row.id), row.label), updatedAt: row.updated_at
  })));
}

export async function createProject(db, keys, body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(name) || /\.$/.test(name) || description.length > 500) {
    fail(400, 'Use a repository name of up to 80 letters, numbers, dots, underscores or hyphens.');
  }
  const id = crypto.randomUUID();
  const updatedAt = Date.now();
  const [nameTag, label, manifest] = await Promise.all([
    sign(keys, 'name:' + name.toLowerCase()),
    seal(keys, labelContext(id), {name, description}),
    seal(keys, manifestContext(id, 1), [])
  ]);
  try {
    const [created] = await db.batch([
      db.prepare(`INSERT INTO ra_code_projects(id,name_tag,label,manifest,version,mutation_id,updated_at)
        SELECT ?,?,?,?,1,?,? WHERE (SELECT COUNT(*) FROM ra_code_projects)<?`)
        .bind(id, nameTag, label, manifest, id, updatedAt, maxProjects),
      db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at)
        SELECT 'repo.create',id,? FROM ra_code_projects WHERE id=?`).bind(updatedAt, id)
    ]);
    if (!created.meta.changes) fail(409, 'The workspace has reached its repository limit.');
  } catch (error) {
    if (uniqueError.test(error.message)) fail(409, 'A repository with this name is already in use.');
    throw error;
  }
  return {id, name, description, version: 1, updatedAt, files: []};
}

export async function getProject(db, keys, id) {
  const row = await db.prepare('SELECT * FROM ra_code_projects WHERE id=?').bind(id).first();
  if (!row) fail(404, 'Repository not found.');
  const [label, files] = await Promise.all([
    unseal(keys, labelContext(id), row.label),
    unseal(keys, manifestContext(id, row.version), row.manifest)
  ]);
  return {id, ...label, files, version: row.version, updatedAt: row.updated_at};
}

export async function deleteProject(db, project, version) {
  confirmVersion(version);
  const [deleted] = await db.batch([
    db.prepare('DELETE FROM ra_code_projects WHERE id=? AND version=?').bind(project.id, version),
    db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at)
      SELECT 'repo.delete',?,? WHERE changes()=1`).bind(project.id, Date.now())
  ]);
  if (!deleted.meta.changes) fail(409, 'This repository changed. Reopen it before deleting.');
}

function findFile(project, id) {
  const file = project.files.find(entry => entry.id === id);
  if (!file) fail(404, 'File not found.');
  return file;
}

export async function getRevision(db, keys, project, fileId, wantedVersion) {
  const file = findFile(project, fileId);
  const version = wantedVersion ?? file.version;
  if (!Number.isSafeInteger(version) || version < 1) fail(400, 'Invalid revision.');
  const row = await db.prepare(`SELECT payload,note,changed_at FROM ra_code_revisions
      WHERE project_id=? AND file_id=? AND version=?`).bind(project.id, fileId, version).first();
  if (!row) fail(404, 'This revision is unavailable.');
  const context = fileContext(project.id, fileId, version);
  const [content, message] = await Promise.all([
    unseal(keys, context, row.payload),
    unseal(keys, context + ':note', row.note)
  ]);
  const padding = content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0;
  const bytes = content.length * 3 / 4 - padding;
  return {...file, version, bytes, content, message, updatedAt: row.changed_at};
}

export async function listRevisions(db, keys, project, fileId) {
  findFile(project, fileId);
  const rows = (await db.prepare(`SELECT version,note,changed_at FROM ra_code_revisions
    WHERE project_id=? AND file_id=? ORDER BY version DESC LIMIT ?`)
    .bind(project.id, fileId, maxRevisions).all()).results;
  return Promise.all(rows.map(async row => ({
    version: row.version, updatedAt: row.changed_at,
    message: await unseal(keys, fileContext(project.id, fileId, row.version) + ':note', row.note)
  })));
}

export function decodeContent(input, maxBytes = maxFileBytes) {
  if (typeof input !== 'string' || input.length > 4 * Math.ceil(maxBytes / 3)) {
    fail(413, 'The file is too large.');
  }
  if (!/^(?:[A-Za-z0-9+/]*)(?:={0,2})$/.test(input) || input.length % 4) fail(400, 'Invalid file data.');
  let bytes;
  try {
    bytes = unbase64(input);
  } catch {
    fail(400, 'Invalid file data.');
  }
  if (bytes.length > maxBytes) fail(413, 'The file is too large.');
  return bytes;
}

async function writeManifest(db, keys, project, files, statements) {
  const version = project.version + 1;
  const mutation = crypto.randomUUID();
  const now = Date.now();
  const manifest = await seal(keys, manifestContext(project.id, version), files);
  const guard = 'EXISTS (SELECT 1 FROM ra_code_projects WHERE id=? AND mutation_id=?)';
  const bindGuard = [project.id, mutation];
  const [updated] = await db.batch([
    db.prepare('UPDATE ra_code_projects SET manifest=?,version=?,mutation_id=?,updated_at=? WHERE id=? AND version=?')
      .bind(manifest, version, mutation, now, project.id, project.version),
    ...statements(guard, bindGuard, now)
  ]);
  if (!updated.meta.changes) fail(409, 'This repository changed in another tab. Refresh it and retry.');
  return version;
}

export async function saveFile(db, keys, project, body) {
  const path = safePath(body.path);
  confirmVersion(body.baseVersion);
  const pathKey = path.toLowerCase();
  const old = project.files.find(item => item.path.toLowerCase() === pathKey);
  if ((old?.version || 0) !== body.baseVersion || (old && old.path !== path)) {
    fail(409, 'This file already exists or changed. Reopen it before saving.');
  }
  if (project.files.some(entry => {
    const other = entry.path.toLowerCase();
    return other.startsWith(pathKey + '/') || pathKey.startsWith(other + '/');
  })) fail(409, 'A file and a folder cannot share the same path.');
  const bytes = decodeContent(body.content);
  const remaining = project.files.filter(entry => entry.id !== old?.id);
  const total = remaining.reduce((sum, file) => sum + file.bytes, bytes.length);
  if (remaining.length >= maxFiles || total > maxProjectBytes) fail(413, 'This repository has reached its storage limit.');
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length > 160) fail(400, 'Keep revision messages within 160 characters.');

  const file = {
    id: old?.id || crypto.randomUUID(), path, bytes: bytes.length, version: (old?.version || 0) + 1, updatedAt: Date.now()
  };
  const context = fileContext(project.id, file.id, file.version);
  const [payload, note] = await Promise.all([
    seal(keys, context, base64(bytes)),
    seal(keys, context + ':note', message || (old ? 'Edit file' : 'Add file'))
  ]);
  const version = await writeManifest(db, keys, project, [...remaining, file], (guard, parameters, now) => [
    db.prepare(`INSERT INTO ra_code_revisions(project_id,file_id,version,payload,note,changed_at)
      SELECT ?,?,?,?,?,? WHERE ${guard}`).bind(project.id, file.id, file.version, payload, note, now, ...parameters),
    db.prepare(`DELETE FROM ra_code_revisions WHERE project_id=? AND file_id=? AND version<=? AND ${guard}`)
      .bind(project.id, file.id, file.version - maxRevisions, ...parameters),
    db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at) SELECT ?,?,? WHERE ${guard}`)
      .bind(old ? 'file.save' : 'file.add', file.id, now, ...parameters)
  ]);
  return {file, version};
}

export async function deleteFile(db, keys, project, id, version) {
  const file = findFile(project, id);
  confirmVersion(version);
  if (file.version !== version) fail(409, 'This file changed. Reopen it before deleting.');
  return writeManifest(db, keys, project, project.files.filter(entry => entry.id !== id), (guard, parameters, now) => [
    db.prepare(`DELETE FROM ra_code_revisions WHERE project_id=? AND file_id=? AND ${guard}`)
      .bind(project.id, id, ...parameters),
    db.prepare(`INSERT INTO ra_code_audit(action,resource_id,occurred_at) SELECT 'file.delete',?,? WHERE ${guard}`)
      .bind(id, now, ...parameters)
  ]);
}
