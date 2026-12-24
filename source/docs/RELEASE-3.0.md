# Archives 3.0 — Research Workspace

Open **Workspace** in the main navigation, or go to `/hub`. This release contains 200 new and expanded capabilities: 40 for users, 45 for organizations, 55 for records, 45 for AI research, and 15 for staff. The exact numbered registry is [FEATURES-200.md](../FEATURES-200.md), with a machine-readable [JSON copy](../FEATURES-200.json). The same searchable catalog is available in Workspace → What’s new.

## Users and research

Your Archives account now holds research notes, saved searches, collections, reading progress, follows, and notification preferences. These synchronize through the existing database. Profiles are private until their owner explicitly publishes them. Collection sharing is private by default; public links omit private annotations and documents the visitor cannot access. Private data is checked on the server for every request. Editing uses version checks so stale tabs cannot silently overwrite newer changes.

Explore searches the complete published catalog of records and organization pages before pagination. It combines type, category, organization, tag, language, creator, updated-date and event-date filters. Use selected records for comparisons, JSON/CSV export, BibTeX, bibliography copying or AI context. Structured metadata has its own history. The existing record editor still controls the authoritative formatted content, sources, drafts and publication revisions. Research details are linked from each record.

Member submissions remain private during review. Staff may accept, reject or request changes with feedback. Acceptance does not publish a record. The archive owner curates a final record through the existing editor, publishes it, then links the accepted submission to that record. A staff member cannot review their own submission.

## Organizations

Community profiles add a mission, tagline, directory category, location, founding date, website, contact address, color and tags. Owners control profiles and membership decisions. Editors and owners manage announcements, events and resource links. Team directories require membership; roster exports and analytics require ownership. Membership requests grant only the role the owner approves. Owners cannot leave their own organization.

Announcements support pinning, expiry and withdrawal. Events support UTC scheduling, calendar views, Going/Maybe/cancelled RSVPs, atomic capacity enforcement, organizer-only attendee rosters and `.ics` downloads. Resource links can be public or members-only. Archived organizations, unpublished posts and private resources stay out of public views. Public posting respects the existing publishing restrictions. Staff Operations remains the place for leave requests, shifts, sanctions, appeals and the BloxCord-inspired moderation desk.

## AI research

Create research threads, choose among 16 workflows, select up to four published records and optionally one of your own notes. The last three exchanges can continue the conversation. Response format and length controls are sent to the provider. General guidance is labeled separately from responses with archive citations; no live web browsing is implied. Invalid, invented or unused source numbers trigger the archive-excerpt fallback. Excerpts are shown honestly when the provider is unavailable or disabled.

AI uses the existing encryption configuration and optional Groq provider configuration. No new service or secret is introduced. Preserve the existing workspace key when updating. If encryption is not configured, the server explains that research is unavailable rather than keeping unencrypted exchanges. Thread titles, notes, templates, profile data and collection metadata have account access controls and are not encrypted by this feature.

Versioned consent explains the exact context sent to the provider and retained in the encrypted prompt audit. The archive owner can review that audit. Research exchanges expire after 30 days. Clearing a conversation removes its exchanges and linked prompt entries from active storage. Deleting a prompt through existing AI history also removes its linked research exchange. Provider retention and database recovery backups follow their existing policies. Feedback, copying, text export, saving notes, and permission-checked draft creation are available for each response. Review generated content before publication.

## Operational limits

Lists are bounded for a responsive Cloudflare application: Explore returns 25 documents per page with an exact total; the directory returns up to 200 organizations; workspace item lists, reading lists, notification views, organization post lists and staff queues return up to 100 entries per view; team and attendee rosters return up to 500 people. A collection holds up to 200 documents. Research threads hold up to 60 exchanges within the 30-day retention window. Personal workspace export includes up to 1,000 items, reading entries and collection entries and reports truncation; conversation exports are available separately from each thread. Metadata history returns the newest 50 changes. Search inputs and submitted content are bounded and server-validated. These features do not send external emails or Discord/Roblox commands.

## Deployment and future updates

Migration `007-research-hub.sql` is additive and runs automatically before API traffic. Earlier migrations stay immutable. The same users, password hashes, organization ownership, IDs, records, D1 `DB` binding, GitHub repository, Cloudflare Pages project, custom domain and DNS configuration are retained.

The repository commits the prebuilt application at both its root and `dist/`. The root build verifies hashes and copies those files; no application compilation, database command, or DNS reconnection is required by the site owner. For future development, `npm run release` inside `source/` tests, builds and synchronizes runtime copies. Commit source and generated runtime files together. The ready-upload ZIP is an alternate distribution with its files at the ZIP root. The complete source ZIP retains editable application code and tests.

## Validation

The release includes regression coverage for legacy and 2.6 database upgrades, account and editor flows, private collection sharing, the full-catalog explorer beyond 100 records, metadata revisions, relationships, memberships, posts, event capacity races, submissions, staff permissions and leave, encrypted research, context consent, citation fallback and service controls. The release process also verifies an extracted upload archive and its exact bundled Worker. Browser checks and final counts are recorded in `VALIDATION-3.0.md` after completion.
