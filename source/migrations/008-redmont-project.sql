CREATE TABLE IF NOT EXISTS ra_org_privacy (
 organization_id INTEGER PRIMARY KEY REFERENCES organizations(id),
 is_private INTEGER NOT NULL DEFAULT 0 CHECK(is_private IN (0,1)),
 password_hash TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1,
 CHECK(is_private=0 OR length(password_hash)>0)
);
CREATE TABLE IF NOT EXISTS ra_org_entry (
 organization_id INTEGER NOT NULL REFERENCES organizations(id),
 session_hash TEXT NOT NULL REFERENCES sessions(session_token_hash) ON DELETE CASCADE,
 revision INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 PRIMARY KEY(organization_id,session_hash)
);
CREATE TABLE IF NOT EXISTS ra_research_host (
 id INTEGER PRIMARY KEY CHECK(id=1), token_hash TEXT NOT NULL DEFAULT '',
 label TEXT NOT NULL DEFAULT 'My Qwen computer', last_seen INTEGER NOT NULL DEFAULT 0,
 max_websites INTEGER NOT NULL DEFAULT 5 CHECK(max_websites BETWEEN 1 AND 30),
 revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO ra_research_host(id) VALUES(1);
CREATE TABLE IF NOT EXISTS ra_research_jobs (
 id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),
 prompt TEXT NOT NULL,max_websites INTEGER NOT NULL CHECK(max_websites BETWEEN 1 AND 30),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','completed','failed','cancelled')),
 results TEXT NOT NULL DEFAULT '[]',error TEXT NOT NULL DEFAULT '',
 attempts INTEGER NOT NULL DEFAULT 0,lease_hash TEXT NOT NULL DEFAULT '',lease_until INTEGER NOT NULL DEFAULT 0,
 host_hash TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ra_research_jobs_owner ON ra_research_jobs(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ra_research_jobs_queue ON ra_research_jobs(status,created_at);
UPDATE ra_site_settings SET revision=revision+1,values_json=json_set(values_json,
 '$.siteName','Redmont Project',
 '$.heroEyebrow','Creators · Advertisers · Research',
 '$.heroHeading','Information, websites and data.'||char(10)||'One connected project.',
 '$.heroIntro','Find credible websites with local AI and organize information in spaces built for creators and advertisers.',
 '$.footerMotto','Centralize information. Create with confidence.') WHERE id=1;
