import {codeAudit} from './code-projects.js';
import {privateJSON} from './admin-data.js';
import {migrations} from './schema.generated.js';
import {siteSettings} from './site-settings.js';
import {fail} from './security.js';
import {VERSION} from './version.js';

export function enforcePublicServices(settings, operation, path, method) {
  if (method === 'GET' || method === 'HEAD' || path.startsWith('/api/staff/')) return;
  const security = ['/api/login', '/api/logout', '/api/reset-password', '/api/change-password',
    '/api/recovery-code', '/api/account/sessions'].includes(path) || path === '/api/ai-history' || path.startsWith('/api/ai-history/');
  if (settings.maintenance && !security) fail(503, 'Public submissions and archive changes are paused for maintenance.');
  if (!settings.registrationsOpen && path === '/api/register') fail(503, 'New registrations are paused.');
  if (!settings.organizationsOpen && operation?.event === 'organization-created') fail(503, 'New organizations are paused.');
  if (!settings.organizationWritesOpen && operation?.page) fail(503, 'Changes to organization pages are paused.');
  if (!settings.correctionsOpen && operation?.family === 'corrections') fail(503, 'New corrections are paused.');
}

export async function readinessReport(env) {
  const db = env.DB;
  const {values} = await siteSettings(db);
  const probes = [
    ['Database schema', async () => {
      const {results} = await db.prepare('SELECT id,checksum FROM ra_schema_migrations').all();
      const installed = new Map(results.map(row => [row.id, row.checksum]));
      return migrations.every(migration => installed.get(migration.id) === migration.checksum);
    }],
    ['Archive reading', async () => Boolean(await db.prepare(`SELECT
      (SELECT id FROM archive_records LIMIT 1) AS sample_record,
      (SELECT id FROM pages LIMIT 1) AS sample_page,
      (SELECT page_id FROM ra_page_holds LIMIT 1) AS sample_hold`).first())],
    ['Staff assignments', async () => !(await db.prepare(`SELECT 1 FROM ra_correction_work w
      LEFT JOIN ra_staff s ON s.user_id=w.assigned_user_id
      WHERE w.assigned_user_id IS NOT NULL AND (s.user_id IS NULL OR s.state='removed') LIMIT 1`).first())],
    ['Service journal', async () => Boolean(await db.prepare(`SELECT
      (SELECT id FROM ra_service_events WHERE expires_at>? LIMIT 1) AS retained,
      (SELECT id FROM ra_code_audit LIMIT 1) AS audit`).bind(Date.now()).first())]
  ];
  const results = await Promise.allSettled(probes.map(([, probe]) => probe()));
  const checks = probes.map(([label], index) => ({
    label, ready: results[index].status === 'fulfilled' && results[index].value === true
  }));
  return {
    version: VERSION,
    checked_at: new Date().toISOString(),
    ready: checks.every(check => check.ready),
    checks,
    services: {
      maintenance: values.maintenance, registrations: values.registrationsOpen, organizations: values.organizationsOpen,
      organization_page_changes: values.organizationWritesOpen, corrections: values.correctionsOpen,
      external_runner_jobs: values.runnerJobsOpen
    }
  };
}

export async function serviceCommand(env, action) {
  const db = env.DB;
  if (action === 'clear-expired-sessions') {
    const [publicSessions, ownerSessions] = await db.batch([
      db.prepare(`DELETE FROM sessions WHERE id IN (SELECT id FROM sessions
        WHERE julianday(expires_at)<=julianday('now') ORDER BY expires_at LIMIT 500)`),
      db.prepare(`DELETE FROM ra_code_sessions WHERE token_hash IN (SELECT token_hash FROM ra_code_sessions
        WHERE expires_at<=? ORDER BY expires_at LIMIT 500)`).bind(Date.now()),
      codeAudit(db, 'admin.clear-expired-sessions')
    ]);
    return privateJSON({affected: publicSessions.meta.changes + ownerSessions.meta.changes});
  }
  const report = await readinessReport(env);
  await codeAudit(db, 'admin.' + action).run();
  return privateJSON(report, action === 'export-status'
    ? {'Content-Disposition': 'attachment; filename="Redmont-Service-Status.json"'} : {});
}
