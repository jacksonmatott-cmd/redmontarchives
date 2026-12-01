import {archiveOwner, checkOrigin, fail, HttpError, json, rateLimit, readBody, verifyPassword} from './security.js';
import {codeConfiguration, codeCookie, codeKeys, canEnter, makeEntry, newCodeSession, requireCodeSession, unbase64} from './code-crypto.js';
import {codeSequence} from './code-shortcut.js';
import {codeAPI, codeNotFound, codePage, codeUI, loginScript, privateResponse} from './code-pages.js';
import {
  codeAudit, createProject, deleteFile, deleteProject, getProject, getRevision, listProjects, listRevisions,
  saveFile, uuidPattern
} from './code-projects.js';
import {getRun, queueRun, runnerRequest, runnerStatus} from './code-jobs.js';
import {ensureDatabase} from './schema.js';
import {developerCentralRoute} from './code-portal.js';
import {adminAPI} from './admin-api.js';

const runtimeCSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'";
const appContents = typeof __CODE_APP__ === 'string' ? __CODE_APP__ : '';
const styleContents = typeof __CODE_STYLES__ === 'string' ? __CODE_STYLES__ : '';
const runtimeContents = typeof __CODE_RUNTIME__ === 'string' ? __CODE_RUNTIME__ : '';

export function isCodeRoute(path) {
  return path === codeUI || path.startsWith(codeUI + '/') || path === codeAPI || path.startsWith(codeAPI + '/');
}

export async function codeRoute(request, env, path) {
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const isAPI = path.startsWith(codeAPI + '/');
  const config = codeConfiguration(env);
  if (!config) {
    return path === codeAPI + '/entry' && method === 'POST'
      ? json({error: 'Set the REDMONT_CODE_WORKSPACE production secret in Cloudflare Pages.'}, 503) : codeNotFound();
  }
  const db = env.DB;
  try {
    const keys = await codeKeys(config.key);
    if (path === codeUI + '/sign-in' || path === codeUI + '/sign-in.js') {
      if (method !== 'GET' || !await canEnter(request, keys)) return codeNotFound();
      return path.endsWith('.js') ? privateResponse(loginScript, 'text/javascript') : codePage(true);
    }
    if (!isAPI) {
      if (method !== 'GET') return codeNotFound();
      await ensureDatabase(db);
      await requireCodeSession(request, db, config.passwordHash);
      if (path === codeUI) return codePage(false);
      if (path === codeUI + '/app.js' && appContents) return privateResponse(appContents, 'text/javascript');
      if (path === codeUI + '/ui.css' && styleContents) return privateResponse(styleContents, 'text/css');
      if (path === codeUI + '/runtime.js' && runtimeContents) {
        const source = new Blob([unbase64(runtimeContents)]).stream().pipeThrough(new DecompressionStream('gzip'));
        return privateResponse(source, 'text/javascript', 200, {'Content-Security-Policy': runtimeCSP});
      }
      return developerCentralRoute(path) || codeNotFound();
    }

    if (!['GET', 'POST', 'DELETE'].includes(method)) fail(405, 'Method not allowed.');
    const action = path.slice(codeAPI.length);
    let body;
    if (method !== 'GET') {
      checkOrigin(request);
      if (action === '/login' && !await canEnter(request, keys)) fail(401, 'Open a fresh owner sign-in from the archive.');
      body = await readBody(request);
    }
    await ensureDatabase(db);
    if (action === '/entry' && method === 'POST') {
      if (!Array.isArray(body.keys) || body.keys.length !== codeSequence.length ||
          !codeSequence.every((key, i) => key === body.keys[i])) return codeNotFound();
      return json({open: codeUI + '/sign-in'}, 200, {'Set-Cookie': await makeEntry(request, keys)});
    }
    if (action === '/login' && method === 'POST') {
      await rateLimit(db, request, 'code-owner-login', 8, 900);
      if (body.username !== archiveOwner || typeof body.password !== 'string' || body.password.length > 256 ||
          !await verifyPassword(body.password, config.passwordHash)) fail(401, 'Invalid username or password.');
      const cookie = await newCodeSession(request, db, config.passwordHash);
      await codeAudit(db, 'session.sign_in').run();
      return json({ok: true}, 200, {'Set-Cookie': cookie});
    }
    if (action === '/runner' && method === 'POST') return json(await runnerRequest(request, env, keys, body));

    const session = await requireCodeSession(request, db, config.passwordHash);
    if (action.startsWith('/admin/')) return await adminAPI(env, method, action.slice('/admin'.length), body, new URL(request.url).searchParams);
    if (action === '/logout' && method === 'POST') {
      await db.batch([
        db.prepare('DELETE FROM ra_code_sessions WHERE token_hash=?').bind(session),
        codeAudit(db, 'session.sign_out')
      ]);
      return json({ok: true}, 200, {'Set-Cookie': codeCookie(request, 'redmont_code_session', '', 0)});
    }
    if (action === '/projects') {
      if (method === 'GET') return json({projects: await listProjects(db, keys), runner: await runnerStatus(db, env)});
      if (method === 'POST') return json({project: await createProject(db, keys, body)}, 201);
    }
    if (action === '/runner-status' && method === 'GET') return json(await runnerStatus(db, env));

    const pieces = action.split('/');
    const [, projects, projectId, sub, id, tail] = pieces;
    if (projects !== 'projects' || !uuidPattern.test(projectId) || pieces.length > 6) fail(404, 'Route not found.');
    const project = await getProject(db, keys, projectId);
    if (!sub && pieces.length === 3) {
      if (method === 'GET') return json({project});
      if (method === 'DELETE') {
        await deleteProject(db, project, body.version);
        return json({ok: true});
      }
    }
    if (sub === 'files' && !id && pieces.length === 4 && method === 'POST') {
      return json(await saveFile(db, keys, project, body), body.baseVersion ? 200 : 201);
    }
    if (sub === 'files' && uuidPattern.test(id)) {
      if (tail === 'history' && method === 'GET') return json({revisions: await listRevisions(db, keys, project, id)});
      if (!tail && pieces.length === 5) {
        if (method === 'GET') {
          const version = new URL(request.url).searchParams.get('version');
          return json({file: await getRevision(db, keys, project, id, version === null ? undefined : Number(version))});
        }
        if (method === 'DELETE') return json({version: await deleteFile(db, keys, project, id, body.version)});
      }
    }
    if (sub === 'runs') {
      if (!id && pieces.length === 4 && method === 'POST') return json(await queueRun(db, env, keys, project, body), 202);
      if (uuidPattern.test(id) && pieces.length === 5 && method === 'GET') return json(await getRun(db, keys, project, id));
    }
    fail(404, 'Route not found.');
  } catch (error) {
    if (!isAPI) {
      if (!(error instanceof HttpError)) console.error('Code workspace page failed:', error.name);
      return codeNotFound();
    }
    if (error instanceof HttpError) {
      return json({error: error.message}, error.status, error.status === 429 ? {'Retry-After': '900'} : {});
    }
    console.error('Code workspace request failed:', error.name);
    return json({error: 'The workspace request could not be completed.'}, 500);
  }
}
