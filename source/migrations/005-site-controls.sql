CREATE TABLE IF NOT EXISTS ra_site_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL DEFAULT 0,
  values_json TEXT NOT NULL DEFAULT '{}',
  mutation_id TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO ra_site_settings(id) VALUES(1);

CREATE TABLE IF NOT EXISTS ra_moderation_accounts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  signup TEXT NOT NULL DEFAULT 'approved' CHECK(signup IN ('approved','pending','declined')),
  review_note TEXT NOT NULL DEFAULT '',
  creation_blocked INTEGER NOT NULL DEFAULT 0 CHECK(creation_blocked IN (0,1)),
  publishing_blocked INTEGER NOT NULL DEFAULT 0 CHECK(publishing_blocked IN (0,1)),
  corrections_blocked INTEGER NOT NULL DEFAULT 0 CHECK(corrections_blocked IN (0,1))
);
CREATE INDEX IF NOT EXISTS ra_moderation_signup ON ra_moderation_accounts(signup,user_id);

CREATE TABLE IF NOT EXISTS ra_staff (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('moderator','editorial','operations','auditor')),
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','paused','removed')),
  title TEXT NOT NULL DEFAULT '',
  availability TEXT NOT NULL DEFAULT 'available' CHECK(availability IN ('available','away','off-duty')),
  may_resolve INTEGER NOT NULL DEFAULT 0 CHECK(may_resolve IN (0,1)),
  may_hold INTEGER NOT NULL DEFAULT 0 CHECK(may_hold IN (0,1)),
  may_export INTEGER NOT NULL DEFAULT 0 CHECK(may_export IN (0,1))
);

CREATE TABLE IF NOT EXISTS ra_correction_work (
  correction_id INTEGER PRIMARY KEY REFERENCES ra_corrections(id) ON DELETE CASCADE,
  priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 1 AND 3),
  owner_review INTEGER NOT NULL DEFAULT 0 CHECK(owner_review IN (0,1)),
  assigned_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS ra_correction_assignment ON ra_correction_work(assigned_user_id,correction_id);
CREATE TABLE IF NOT EXISTS ra_correction_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  correction_id INTEGER NOT NULL REFERENCES ra_corrections(id) ON DELETE CASCADE,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  note TEXT NOT NULL,
  occurred_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ra_correction_notes_report ON ra_correction_notes(correction_id,id DESC);

CREATE TABLE IF NOT EXISTS ra_page_holds (
  page_id INTEGER PRIMARY KEY REFERENCES pages(id) ON DELETE CASCADE,
  correction_id INTEGER REFERENCES ra_corrections(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  occurred_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ra_service_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  family TEXT NOT NULL CHECK(family IN ('auth','registrations','organizations','publishing','corrections','assistant','failures')),
  event TEXT NOT NULL,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS ra_service_events_expiry ON ra_service_events(expires_at,id);
CREATE INDEX IF NOT EXISTS ra_service_events_family ON ra_service_events(family,id DESC);
CREATE INDEX IF NOT EXISTS ra_service_events_repeat ON ra_service_events(family,event,status,occurred_at DESC);

ALTER TABLE ra_code_audit ADD COLUMN actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
