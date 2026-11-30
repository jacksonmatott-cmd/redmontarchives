CREATE TABLE IF NOT EXISTS ra_code_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ra_code_sessions_expiry ON ra_code_sessions(expires_at);

CREATE TABLE IF NOT EXISTS ra_code_projects (
  id TEXT PRIMARY KEY,
  name_tag TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  manifest TEXT NOT NULL,
  version INTEGER NOT NULL,
  mutation_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ra_code_revisions (
  project_id TEXT NOT NULL REFERENCES ra_code_projects(id) ON DELETE CASCADE,
  file_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  note TEXT NOT NULL,
  changed_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, file_id, version)
);

CREATE TABLE IF NOT EXISTS ra_code_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  resource_id TEXT,
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ra_code_audit_time ON ra_code_audit(occurred_at);

CREATE TABLE IF NOT EXISTS ra_code_runner (
  token_hash TEXT PRIMARY KEY,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ra_code_jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES ra_code_projects(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'finished')),
  task TEXT,
  result TEXT,
  lease_hash TEXT,
  queued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ra_code_jobs_queue ON ra_code_jobs(state, queued_at);
CREATE INDEX IF NOT EXISTS ra_code_jobs_expiry ON ra_code_jobs(expires_at);
