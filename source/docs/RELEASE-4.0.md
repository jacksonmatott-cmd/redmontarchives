# Redmont Project 4.0

Redmont Project centralizes information, websites and data for creators and advertisers. This is an additive update to the existing Cloudflare Pages deployment and D1 database. The repository slug, domain, session cookies, user identities, passwords, organization IDs, ownership, records and all existing owner/staff/admin tools are retained.

## Website research

Open `/research` or **Workspace → Website research**. Signed-in users submit a consented prompt. An owner-paired local Windows program searches the web, reads eligible public pages and uses an installed local Qwen model to score/select them. The result renderer and response validator accept only `url` and integer `credibility` fields. Model prose, rationales, invented URLs and thinking output are not displayed. Results use the full 1–10 scale; the host caps scores from truncated page excerpts at 7. Scores are estimates, not guarantees.

The owner opens `/research-host` to set the global website limit (1–30), create/replace a token or revoke a host. The local program has a second cap; the smaller limit applies. In-progress results are clamped to the current global cap when uploaded. Older saved results retain their request limit.

The local host pulls jobs over outbound HTTPS. It requires Python 3.11+, Ollama and an installed local Qwen model. It never exposes Ollama or listens for inbound connections. Windows stores its token using DPAPI. The website has a downloadable prebuilt companion ZIP. No cloud AI credential, tunnel, paid database or paid search account is required. Free search services can throttle, and the computer must stay awake.

The narrow host token grants only research claim/heartbeat/completion access. Tokens are stored as digests on the website. Atomic job claims, expiring renewable leases, stale upload rejection, host revocation, bounded retries, per-user queues and rate limits protect work. Prompts/results expire after 30 days and users can delete their own jobs. The host operator receives prompts, search providers receive search queries, and fetched websites see page requests. There is no silent code update mechanism.

The previous public Groq generation endpoints return HTTP 410 with the new research location. Their encrypted history/audit tools remain available for existing entries. Existing historical conversations, records and all admin controls are preserved.

## Private organizations

On creation or in **Organization → Organization settings → Organization privacy**, the owner can enable **Private** and set an entry password (8–256 characters). The password is hashed with the existing password hashing library; it is never returned by APIs or exported. Private organizations and their pages are excluded from public directories, feeds, statistics, sitemaps, unified exploration, general search and public shared collections. Direct reads of pages, posts, team/profile content and document metadata require organization entry access. Organization owners and the project administrator retain management access. Entry passwords do not grant editor/member roles or draft access.

Visitors must log in and enter the organization password. An entry grant is tied to the current login session, expires after eight hours and becomes invalid on a privacy/password revision change. Ending a login session revokes its grants. Owner-created public organizations continue behaving as before.

## Deployment

Migration `008-redmont-project.sql` applies automatically through the existing checksum-verified D1 upgrade system. Earlier migrations are unchanged. Initial rebrand copy is applied once, preserving all other customization/services settings. Future owner customization remains editable. The existing Git-connected Pages project builds/copies the prebuilt root files; source and `dist/` stay synchronized.

The public research UI needs no new Cloudflare secrets. Do not change DNS or the existing `DB` binding. Updating GitHub does not install programs on the owner's computer: download, pair and start the host once on that machine.
