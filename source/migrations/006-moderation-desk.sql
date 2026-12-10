CREATE TABLE IF NOT EXISTS ra_mod_permissions (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 can_issue INTEGER NOT NULL DEFAULT 0 CHECK(can_issue IN (0,1)),
 can_manage INTEGER NOT NULL DEFAULT 0 CHECK(can_manage IN (0,1)),
 weekly_minutes INTEGER NOT NULL DEFAULT 0 CHECK(weekly_minutes BETWEEN 0 AND 10080),
 department TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS ra_mod_cases (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 mutation_id TEXT NOT NULL UNIQUE,
 subject_user_id INTEGER REFERENCES users(id),
 subject TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('archive','roblox','discord','staff')),
 type TEXT NOT NULL,
 reason TEXT NOT NULL,
 evidence_json TEXT NOT NULL DEFAULT '[]',
 private_note TEXT NOT NULL DEFAULT '',
 rule TEXT NOT NULL DEFAULT '',
 discretionary TEXT NOT NULL DEFAULT '',
 classified INTEGER NOT NULL DEFAULT 0 CHECK(classified IN (0,1)),
 locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0,1)),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
 execution TEXT NOT NULL DEFAULT 'recorded' CHECK(execution IN ('recorded','enforced','confirmed')),
 issued_by INTEGER NOT NULL REFERENCES users(id),
 created_at INTEGER NOT NULL,
 expires_at INTEGER,
 version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ra_mod_cases_subject ON ra_mod_cases(subject_user_id,id DESC);
CREATE INDEX IF NOT EXISTS ra_mod_cases_scope ON ra_mod_cases(scope,type,status,expires_at);
CREATE TABLE IF NOT EXISTS ra_mod_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER NOT NULL REFERENCES ra_mod_cases(id),
 actor_user_id INTEGER NOT NULL REFERENCES users(id),
 action TEXT NOT NULL,
 note TEXT NOT NULL,
 occurred_at INTEGER NOT NULL,
 version INTEGER NOT NULL,
 UNIQUE(case_id,version)
);
CREATE TABLE IF NOT EXISTS ra_mod_appeals (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 case_id INTEGER NOT NULL REFERENCES ra_mod_cases(id),
 user_id INTEGER NOT NULL REFERENCES users(id),
 message TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')),
 decision TEXT NOT NULL DEFAULT '',
 reviewer_user_id INTEGER REFERENCES users(id),
 created_at INTEGER NOT NULL,
 reviewed_at INTEGER,
 version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ra_mod_pending_appeal ON ra_mod_appeals(case_id,user_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS ra_staff_leave (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('loa','reduced','minor-forced','major-forced')),
 requested_by INTEGER NOT NULL REFERENCES users(id),
 starts_at INTEGER NOT NULL,
 ends_at INTEGER NOT NULL,
 reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','denied','cancelled','ended')),
 decision TEXT NOT NULL DEFAULT '',
 reviewer_user_id INTEGER REFERENCES users(id),
 created_at INTEGER NOT NULL,
 version INTEGER NOT NULL DEFAULT 1,
 CHECK(ends_at>starts_at)
);
CREATE INDEX IF NOT EXISTS ra_staff_leave_user ON ra_staff_leave(user_id,status,starts_at,ends_at);
CREATE TABLE IF NOT EXISTS ra_staff_shifts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id),
 started_at INTEGER NOT NULL,
 ended_at INTEGER,
 note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS ra_staff_open_shift ON ra_staff_shifts(user_id) WHERE ended_at IS NULL;
