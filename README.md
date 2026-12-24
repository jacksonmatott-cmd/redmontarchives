# Redmont Archives 3.0

Open **Workspace** at `/hub` for synced collections, research notes, advanced record exploration, organization membership and events, threaded AI research, and record submissions. [Read the 200-feature list](source/FEATURES-200.md) and [release guide](source/docs/RELEASE-3.0.md). The update focuses 185 capabilities on users, organizations, records and AI, with 15 for staff.

## Staff Operations

**Staff Operations** is available at `/moderation` from the Archives account navigation. It includes the BloxCord-inspired staff dashboard, a 43-type action catalog covering the public BloxCord log types and both supplied Stateview punishment guides, evidence-linked cases, independent appeals, staff leave, shift tracking, departments, quotas, and owner-managed permissions. Existing moderator staff can issue standard entries; only the owner grants managers. Use your existing Archives account. No new secret or service connection is required.

Archive restrictions are enforced here. Roblox and Discord actions are staff records and do not execute external commands. Database migration `006-moderation-desk.sql` upgrades the existing DB automatically. The same Cloudflare project, custom domain, and GitHub deployment path remain in place. See [the moderation guide](source/docs/MODERATION.md) for permissions, reference sources, and operating boundaries.


This repository updates the existing Cloudflare Pages project for **redmontarchives.com**. Keep the current project, custom domain, DNS records and D1 binding named `DB`.

The repository includes the finished site at its root and in `dist/`. Existing deployments that publish either location can use it without a local build. If the existing build command is `npm run build`, the included build script copies the same finished files into `dist/`.

The server automatically applies compatible database upgrades while retaining existing accounts, passwords, owners and records. Main archive editing stays restricted to `kaelzvx`.

Editable application code and its tests are in [`source/`](source/). For development, run `npm ci`, `npm test`, and `npm run build` from that directory. Publish the resulting files in the repository root and `dist/` together. Source and build metadata are blocked by the site's HTTP handler.

Future updates should be committed to this existing repository and deployed through the same connected Cloudflare Pages project. A routine update does not require reconnecting DNS or moving the domain to a different project. The ready-upload ZIP remains an alternate download, rather than a required deployment step.

See [3.0 validation](source/docs/VALIDATION-3.0.md) for current test and release verification.

## Owner code workspace

See the [configuration guide](source/docs/CODE-WORKSPACE.md) to enable ArcLink Developer Central with one production secret.

## The 100-priority update

[Read the complete implemented list](PRIORITIES-100.md). New tools include advanced search, a browser-local library, reading preferences, editorial notes and tags, correction reports, session controls, RSS and sitemap feeds, and additional editor structure tools. The in-product Help page also lists all 100 priorities.

Historical 2.1 verification is in [its release validation](source/docs/VALIDATION-2.1.md). Run `npm run release` in `source/` to test, rebuild and synchronize runtime copies automatically. The root build validates asset hashes before deploying.
