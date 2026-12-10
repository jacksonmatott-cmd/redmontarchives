# Staff Operations — Archives 2.6

Open `/moderation` or use **Staff Operations** in the Archives navigation. Sign in with your existing Archives account. The owner is the existing `kaelzvx` account; no new credential is introduced. Ordinary members use the same screen to view their own case notices and appeals.

## Included tools

- Overview, searchable logbook, member history search, scope/type/status filters, 50-entry cursor pages and CSV export of the visible page.
- 43 action types: all 11 named types on BloxCord’s public logbook page, its published machine-ban feature, the distinct action types from the supplied Stateview guides, and five enforceable Archives restrictions. Promotions, comments and SHR notes are included as non-punitive log categories. Forced leave is in staff availability rather than the punishment catalog.
- Evidence links, original reasons, policy references, discretionary explanations, manager-only notes, classified cases, owner locks, expiry, revocation and append-only case events. The original reason and evidence are never overwritten by a later action.
- Account-subject appeals, independent reviewers, written decisions and a seven-day cooldown after rejection. Accepting an appeal revokes its case without removing history.
- Pending leave requests; approval, denial, cancellation, early return, reduced activity and minor/major forced leave; staff coverage and permission checks during full leave.
- Shift clock-in/out, handover notes, current-week activity, department labels and configurable per-member weekly minute goals.
- Owner-controlled staff recruitment, pause/restore, case-issue grants and manager grants. The older correction desk and all developer/admin tools remain available.

## Permissions

| Access | Capabilities |
| --- | --- |
| Archive member | Own case notices and own appeals |
| Existing active moderator | Standard case entries; non-classified logbook; own leave and shifts |
| Other active staff | Own leave and shifts; case access only if granted |
| Manager, explicitly granted by owner | Senior actions, staff-subject cases, classified records, private notes, external-action confirmations, case revocation, team leave/shift views, independent reviews |
| Archive owner | Manager tools, staff grants and owner-locked case changes |

You cannot issue a case against yourself or the owner. Only the owner can change an owner-locked case. An appeal cannot be decided by its applicant or its original issuer. A leave request cannot be approved by its own subject. Ending/cancelling forced leave requires an independent manager. Every write checks current staff state and account restrictions; moderation work and new shifts are blocked during approved full leave.

## Scope and enforcement

Archives account suspension/ban, publishing, organization-creation and correction-submission restrictions are evaluated against the current case state on each request. Expiry and revocation lift only that case’s restriction; they do not erase independent owner restrictions. Suspended accounts retain sign-in and their case/appeal workspace but cannot use the other account services. Existing manual account suspensions retain their original behavior.

Roblox, Discord and staff actions are **records**, not remote commands. No BloxCord account, Roblox key, Discord bot, machine fingerprinting or rank synchronization is introduced. External identifiers are staff-entered, unverified labels. Staff may confirm an action after separately applying it in an authorized external service; revoking the record does not automatically reverse the external action. Evidence is linked through up to five HTTPS URLs, not uploaded or fetched by the Worker.

The Stateview duration table is a reference, not an automatic punishment engine. It does not decide a sanction from a rule violation or automatically demote after warnings. Original Stateview authority levels are not claimed by an Archives role. Staff choose and explain the action; verify the current source when working in another service.

Leave dates include their final day and use UTC. Archives allows requests of 1–90 days for manager review, rather than imposing Stateview’s rank, quota or cooldown rules. Shift time measures staff-entered clock-in time in this workspace, not verified Roblox activity. Weekly totals begin Monday 00:00 UTC and cap each shift at 24 hours. The directory lists up to 100 staff; leave, appeal and shift views show the newest 100 records. Case history retains all data, with the newest 100 events shown in a detail view. CSV exports contain only the current logbook page.

## Reference sources

Checked December 10, 2026; names and short numeric tables are used as reference data. The interface, descriptions, permission model and implementation are original to Archives. No affiliation or official Stateview enforcement authority is implied.

- [BloxCord Logbook](https://bloxcord.net/features/logbook)
- [BloxCord feature list](https://www.bloxcord.net/features)
- [Stateview Disciplinary Enforcement Structure](https://forum.stateview.io/t/disciplinary-enforcement-structure/5758)
- [Stateview In-Game Behavioral Standards & Moderation Procedures](https://forum.stateview.io/t/in-game-behavioral-standards-moderation-procedures/5759)
- [Stateview General Procedures & Policy Overview](https://forum.stateview.io/t/general-procedures-policy-overview/5763)

## Delivery and verification

Migration `006-moderation-desk.sql` is additive and runs automatically before API traffic. Earlier migrations, accounts, IDs, owned organizations, document revisions, encrypted repositories, prompt history and the existing D1 binding are preserved. The existing Cloudflare project and DNS configuration are unchanged.

The release is verified through automated authorization, privacy, case lifecycle, idempotency, service restrictions, independent appeals, leave, forced-leave, shift and upgrade tests, in addition to the existing archive/developer/admin tests. Browser QA uses an isolated local database and synthetic identities; those accounts, records and authentication fixtures are excluded from production artifacts. Production bundles are rebuilt and checked for fixture exclusion before publishing.
