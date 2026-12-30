# Redmont Project 4.0 source

This update adds local Qwen website research and password-protected private organizations while retaining all existing administration tools and data.

Read [Release 4.0](docs/RELEASE-4.0.md) and [the Windows companion guide](qwen-host/README.md).

Developer checks: `npm ci`, `npm test`, `npm run build`, `node tools/sync-runtime.mjs`. The website is delivered prebuilt; end users do not run these commands. Companion checks: `python -m unittest discover -s qwen-host/tests -v`.

<details>
<summary>Previous source documentation</summary>

# Redmont Archives 3.0

The **Research Workspace** is available at `/hub` and in the main navigation. [The 200-feature catalog](FEATURES-200.md) lists 40 user, 45 organization, 55 record, 45 AI and 15 staff capabilities. Read [the release guide](docs/RELEASE-3.0.md) for workflows, access rules, data limits and deployment, and [validation](docs/VALIDATION-3.0.md) for verification.

Migration 007 runs automatically. Existing accounts, records, encryption keys, GitHub and Cloudflare settings are retained. `npm run release` tests, builds and synchronizes the prebuilt root and dist copies for routine updates.

# Redmont Archives 2.6

Open **Staff Operations** from the Archives navigation or `/moderation`. See [the moderation guide](docs/MODERATION.md). The release adds 43 moderation/log types, a case log with evidence and immutable history, classified records and owner locks, account restrictions with expiry/revocation, independent appeals, staff leave, shifts, coverage, departments, quotas, and owner-managed case permissions. Existing archive and developer tools remain available.

The production bundles are committed at the repository root and in `dist/`. `npm run release` tests, rebuilds and synchronizes them for the existing GitHub → Cloudflare deployment. No DNS change, new secret, external integration, or manual SQL step is needed.

# Redmont Archives 2.5

**Admin tools → Advanced controls** contains 65 controls across Customization, Moderation, Logging, Staffing, and Services. These cover public appearance, signup review, page holds, the service journal, staff assignments and permissions, maintenance, and operational diagnostics. The older administration views remain available from **Admin tools**.

Staff sign in with their archive accounts and open **Staff desk**. Moderators and editorial reviewers work on assigned corrections. Service operators and journal reviewers see role-scoped service events. The owner grants extra permissions for correction resolution, page holds, and journal exports. Encrypted AI questions stay under the owner sign-in.

Both audit and journal exports include up to the newest 1,000 matching entries. Changes to journal retention apply to future events. The 2.5 database upgrade runs automatically with the existing binding and workspace secret.

## Redmont Archives 2.4

Open **Admin tools** from ArcLink Developer Central using the owner workspace sign-in. This console handles AI prompt review, account access, session revocation, assistant settings, correction reports, and main archive publishing. Owner actions and individual prompt reads are audited.

Archive search is public. The assistant requires an archive account and keeps new questions encrypted for a 30-day active history. The prompt form links to the AI privacy policy, and users can view or delete their own history. Keep the workspace encryption key when deploying updates so past prompts and repositories remain readable.

The owner code workspace includes encrypted repositories, file and folder uploads, revision history, ZIP export and isolated code execution. [Code workspace setup](docs/CODE-WORKSPACE.md) covers the single Cloudflare secret for repositories and the optional runner.

# Redmont Archives 2.1 update

The complete implemented priority list is in `PRIORITIES-100.md`. It is also available from Help in the site. Run `npm run release` to validate, rebuild and synchronize runtime files for the existing GitHub deployment.

# Redmont Archives 2.0.1

The main deliverable is **`Redmont-Archives-Cloudflare-Upload.zip`**. It contains the finished site with `index.html`, `_worker.js`, the browser bundle, styles, and assets at the ZIP root. It needs no application build or separate database upgrade.

## Deploy

For a Cloudflare Pages **Direct Upload** project, upload the ZIP and deploy.

For the existing **Git-connected `redmontarchives` project**, extract the ZIP and double-click `DEPLOY-CLOUDFLARE.cmd`. Sign in to Cloudflare if prompted. The launcher uploads the prebuilt site; it does not run an application build or ask you to execute SQL. It requires Node.js installed once. Cloudflare does not offer dashboard ZIP uploads on Git-connected projects.

Keep your existing D1 database attached with the binding name **`DB`**. The site automatically applies missing database upgrades on first API access. Existing accounts, passwords, sessions, owners, IDs and content are retained. A completely new Pages project requires selecting its D1 binding once; an upload cannot choose an account-owned database by itself.

Optional `GROQ_API_KEY` and `GROQ_MODEL` runtime settings enable model answers. The assistant returns matching published passages with source links in excerpts-only mode or when no provider key is configured.

## Included features

- Shared rich editor for main archive records and organization pages, including images, tables, fonts, colors, headings, headers/footers, links, alignment, checklists, lists, preview and undo/redo.
- Public formatted views, edited content refresh, drafts, publishing, trash, revision restore, audit history and conflict checks.
- Signup, login, logout, password changes and one-time recovery codes.
- Organization directory, owner/editor/viewer permissions, settings, reversible archiving and exports.
- Eight archive collections, published-record search, source links and optional model summaries.
- Automatic versioned schema upgrades, including simultaneous-startup handling and retry after an interrupted upgrade.

Only the account named `kaelzvx` can create or edit main archive records. Organization pages remain under their owners' and assigned editors' control. Existing users should generate a password-recovery code in Account; new registrations receive one immediately. Reset uses username plus recovery code because the original system has no verified email addresses.

HTTPS image URLs are supported; binary uploads are not required. Document headers/footers are content sections. Optional model answers should be checked against their linked records.

## Future releases

`AGENTS.md` records the user's standing requirement: every Redmont version must include a finished Cloudflare upload ZIP and automatic compatible database upgrades. A source archive alone is not a release.

## Developer source only

This complete source package is secondary to the upload ZIP. Developers can run:

```sh
npm ci
npm test
npm run package
```

Packaging builds the application and writes both the upload ZIP and this source ZIP to the parent folder. Users of the upload ZIP do not need those commands.

Do not modify a previously shipped SQL migration. Add a new ordered migration, test an upgrade from the previous version, rebuild, then verify the extracted upload archive. All server migration statements and version markers are bundled into `_worker.js`.

For a local sample site, use `START-WINDOWS.cmd`, or run `npm run demo` and `npm run dev` after building. The seeding command prints credentials for its disposable local sample accounts. Sample accounts and data stay under `.local` and are excluded from deployment.

The live domain has not been deployed by creation of this package. See `docs/VALIDATION.md` for verification and limits.

</details>
