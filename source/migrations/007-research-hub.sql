CREATE TABLE IF NOT EXISTS ra_hub_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS ra_hub_preferences(user_id INTEGER PRIMARY KEY REFERENCES users(id),revision INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS ra_hub_items(
 id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('note','search','snippet','thread','collection')),
 title TEXT NOT NULL,data TEXT NOT NULL DEFAULT '{}',pinned INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0,trashed INTEGER NOT NULL DEFAULT 0,
 version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ra_hub_items_owner ON ra_hub_items(user_id,kind,trashed,archived,updated_at);
CREATE TABLE IF NOT EXISTS ra_hub_collection_items(
 collection_id TEXT NOT NULL REFERENCES ra_hub_items(id) ON DELETE CASCADE,kind TEXT NOT NULL,document_id INTEGER NOT NULL,
 note TEXT NOT NULL DEFAULT '',position INTEGER NOT NULL DEFAULT 0,added_at INTEGER NOT NULL,PRIMARY KEY(collection_id,kind,document_id)
);
CREATE TABLE IF NOT EXISTS ra_hub_personal(user_id INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL,document_id INTEGER NOT NULL,
 progress TEXT NOT NULL DEFAULT 'unread' CHECK(progress IN ('unread','planned','reading','read')),note TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,kind,document_id));
CREATE TABLE IF NOT EXISTS ra_hub_follows(user_id INTEGER NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('record','page','organization')),target_id INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,kind,target_id));
CREATE INDEX IF NOT EXISTS ra_hub_follow_target ON ra_hub_follows(kind,target_id,user_id);
CREATE TABLE IF NOT EXISTS ra_hub_notifications(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id),family TEXT NOT NULL,title TEXT NOT NULL,link TEXT NOT NULL,dedupe TEXT NOT NULL,read_at INTEGER,created_at INTEGER NOT NULL,UNIQUE(user_id,dedupe));
CREATE INDEX IF NOT EXISTS ra_hub_inbox ON ra_hub_notifications(user_id,id DESC);
CREATE TABLE IF NOT EXISTS ra_hub_org_profiles(organization_id INTEGER PRIMARY KEY REFERENCES organizations(id),revision INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS ra_hub_join_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,organization_id INTEGER NOT NULL REFERENCES organizations(id),user_id INTEGER NOT NULL REFERENCES users(id),role TEXT NOT NULL CHECK(role IN ('viewer','editor')),message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','withdrawn')),decision TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ra_hub_pending_join ON ra_hub_join_requests(organization_id,user_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS ra_hub_joins_org ON ra_hub_join_requests(organization_id,id DESC);
CREATE TABLE IF NOT EXISTS ra_hub_org_posts(id INTEGER PRIMARY KEY AUTOINCREMENT,organization_id INTEGER NOT NULL REFERENCES organizations(id),kind TEXT NOT NULL CHECK(kind IN ('announcement','event','resource')),title TEXT NOT NULL,data TEXT NOT NULL DEFAULT '{}',status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','cancelled')),pinned INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,author_user_id INTEGER NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ra_hub_posts_org ON ra_hub_org_posts(organization_id,kind,status,updated_at);
CREATE TABLE IF NOT EXISTS ra_hub_rsvp(event_id INTEGER NOT NULL REFERENCES ra_hub_org_posts(id),user_id INTEGER NOT NULL REFERENCES users(id),status TEXT NOT NULL CHECK(status IN ('going','maybe','cancelled')),updated_at INTEGER NOT NULL,PRIMARY KEY(event_id,user_id));
CREATE TABLE IF NOT EXISTS ra_hub_record_meta(kind TEXT NOT NULL,document_id INTEGER NOT NULL,version INTEGER NOT NULL DEFAULT 1,data TEXT NOT NULL DEFAULT '{}',PRIMARY KEY(kind,document_id));
CREATE TABLE IF NOT EXISTS ra_hub_meta_history(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,document_id INTEGER NOT NULL,version INTEGER NOT NULL,data TEXT NOT NULL,actor_user_id INTEGER NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ra_hub_meta_document ON ra_hub_meta_history(kind,document_id,id DESC);
CREATE TABLE IF NOT EXISTS ra_hub_relations(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,document_id INTEGER NOT NULL,target_kind TEXT NOT NULL,target_id INTEGER NOT NULL,type TEXT NOT NULL,UNIQUE(kind,document_id,target_kind,target_id,type));
CREATE TABLE IF NOT EXISTS ra_hub_submissions(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id),title TEXT NOT NULL,category TEXT NOT NULL,content TEXT NOT NULL,sources TEXT NOT NULL DEFAULT '[]',stage TEXT NOT NULL DEFAULT 'draft' CHECK(stage IN ('draft','submitted','changes','accepted','rejected','withdrawn','published')),feedback TEXT NOT NULL DEFAULT '',published_record_id INTEGER REFERENCES archive_records(id),version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ra_hub_submission_queue ON ra_hub_submissions(stage,id DESC);
CREATE TABLE IF NOT EXISTS ra_hub_messages(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL REFERENCES ra_hub_items(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id),prompt_id TEXT NOT NULL REFERENCES ra_assistant_prompts(id) ON DELETE CASCADE,ciphertext TEXT NOT NULL,feedback INTEGER NOT NULL DEFAULT 0 CHECK(feedback IN (-1,0,1)),created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ra_hub_message_thread ON ra_hub_messages(thread_id,created_at);
CREATE TABLE IF NOT EXISTS ra_hub_handover(id INTEGER PRIMARY KEY AUTOINCREMENT,author_user_id INTEGER NOT NULL REFERENCES users(id),title TEXT NOT NULL,body TEXT NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ra_hub_reports(id INTEGER PRIMARY KEY AUTOINCREMENT,reporter_user_id INTEGER NOT NULL REFERENCES users(id),post_id INTEGER NOT NULL REFERENCES ra_hub_org_posts(id),message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),decision TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);
