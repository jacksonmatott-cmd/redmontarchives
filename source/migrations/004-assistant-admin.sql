CREATE TABLE IF NOT EXISTS ra_account_controls (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 suspended INTEGER NOT NULL DEFAULT 0 CHECK(suspended IN (0,1)),
 assistant_blocked INTEGER NOT NULL DEFAULT 0 CHECK(assistant_blocked IN (0,1))
);
CREATE INDEX IF NOT EXISTS ra_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS ra_assistant_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
 excerpts_only INTEGER NOT NULL DEFAULT 0 CHECK(excerpts_only IN (0,1))
);
INSERT OR IGNORE INTO ra_assistant_settings(id) VALUES(1);

CREATE TABLE IF NOT EXISTS ra_assistant_prompts (
 id TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
 ciphertext TEXT NOT NULL,
 submitted_at INTEGER NOT NULL,
 result TEXT NOT NULL DEFAULT 'pending' CHECK(result IN ('pending','ai','archive-excerpts','failed'))
);
CREATE INDEX IF NOT EXISTS ra_assistant_prompts_time ON ra_assistant_prompts(submitted_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS ra_assistant_prompts_user ON ra_assistant_prompts(user_id,submitted_at DESC,id DESC);
