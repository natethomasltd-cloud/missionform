# Engineering patterns

What building MissionForm has proven, written down so the next product (Vigilem Core, custom builds) starts from working code instead of a blank page. This is a record, not a framework: nothing here is extracted into a shared library. Copy a pattern into a new codebase when that product needs it, and change it to fit.

**Status** — *Proven*: in MissionForm's code with tests that would fail if it broke. *Designed*: decided, not yet built. *Not started*: out of MissionForm's current scope; noted only so it isn't forgotten.

**Portability.** Every proven pattern is plain PostgreSQL plus a Next.js server. Supabase supplies three things: `auth.uid()`, `auth.jwt()` and the sign-in service. `supabase/local/000_supabase_shim.sql` recreates the first two in about 30 lines, and every test in this repo runs against that shim on stock Postgres. So the database patterns move to any managed Postgres (Azure Database for PostgreSQL included) by carrying the shim and setting `request.jwt.claims` per transaction, exactly as `src/lib/db.ts` already does. Only sign-in itself would need replacing.

---

## 1. Multi-tenant organizational architecture — *Proven*

- **One database, tenant key on every row.** Every tenant table has `church_id`. For Vigilem the same column is the department.
- **Composite foreign keys carry the tenant.** Child rows reference `(church_id, id)`, not just `id`, so a row can't point into another tenant even if the application has a bug, and even for the database owner. Each parent table needs `unique (church_id, id)`.
- **One login, many organizations.** An auth user is one person; each organization has its own `people` row for them, linked by `user_id`. Fits the firefighter who works for two departments.
- **Configuration, not forks.** Branding and mission live in the tenant row as validated JSON; colours are applied at runtime (`churchStyle`, `[data-church]` re-derives the colour aliases per tenant).
- Where: `supabase/migrations/0001_tenancy.sql`, `src/components/shell.tsx`. Tests: `tests/db/isolation.test.js` ("rows cannot point into another church", "one login belongs to several churches").

## 2. Authentication and organizational membership — *Proven locally; not yet against a live Supabase project*

- **Invitation-only.** No public sign-up path exists in the app. Accounts arrive through invitation links (`/auth/confirm`, type `invite`) and set a password.
- **Membership is a row, not a claim.** `church_memberships` (person, role, optional ministry or campus scope, `revoked_at`). Revoking takes effect on the next query; there is no token to wait out.
- **Second factor where the power is.** Admin and staff powers count only in a session with `aal = 'aal2'`, checked in the database (`has_role`), not only in pages. Without it they keep member access. Volunteers aren't burdened with it.
- **Development sign-in that can't ship.** Fictional people, enabled only when `NODE_ENV !== 'production'` and `MF_DEV_AUTH=1`; a production build refuses it (verified with `next start`).
- Where: `0004_second_factor.sql`, `src/lib/session.ts`, `src/app/actions.ts`, `src/app/account/`. Tests: `integrity.test.js` ("an admin without a second factor…", "a revoked membership loses access").

## 3. Role-based authorization and row-level security — *Proven*

- **The database is the only authorization boundary.** The app queries as the signed-in person (`withUser` sets `role authenticated` and the JWT claims for one transaction). There is no privileged query path in request code, so a forgotten check in a page can't leak data.
- **Four helper functions carry every policy:** `my_church_ids()`, `my_person_id(church)`, `has_role(church, roles)`, `has_ministry_role(church, ministry, roles)`. All `security definer` with a fixed `search_path`, so policies don't recurse into each other.
- **Contextual scope.** A role is church-wide (`ministry_id is null`) or scoped to one ministry. A First Impressions leader can't touch Next Gen.
- **Secrets in a table nobody can read.** `integration_secrets`: RLS forced on, no policies, no grants. Only a server-side job with its own credentials reads it.
- **Qualify columns inside policy subqueries.** `exists (select 1 from enrollments e where e.id = activity_events.enrollment_id)`. An unqualified `church_id` inside the subquery silently binds to the inner table. This bug was caught in review before it shipped; keep the habit.
- **Not found and not allowed look the same** (404), so links can't be used to discover what exists.
- Tests that guard the pattern itself: every public table must have RLS and be listed as tenant or global, or the suite fails; for every tenant table, a copy of another tenant's row is refused with `42501`, and updates and deletes touch nothing.

## 4. Audit logging and information integrity — *Proven*

- **Audit by trigger, not by remembering.** `write_audit()` on every tenant table records table, row, action, actor and tenant; archive, restore and revoke are named as such, not filed as "update". The church row audits itself. A test fails if a table with `church_id` has no audit trigger. The log is append-only and readable only by admins with a second factor.
- **Archive, never delete.** People, structure, knowledge, pathways and progress are archived (`archived_at`) or revoked (`revoked_at`). No signed-in role has delete rights on them, and a `before delete` trigger refuses even privileged connections. The single exit is erasing a whole tenant on termination, which must be declared first in the same transaction (`set local missionform.erasing_church = '<id>'`), removes that tenant's audit trail with it, and can't touch another tenant. Vigilem's personnel records and any custom build with records retention take the same shape.
- **Outbox: arrives with its first consumer.** Nothing sends messages or syncs out yet, so there's no outbox table. When the first one does (notifications in MF-017, or Planning Center writes in MF-050), the convention is a tenant table of pending events written in the same transaction as the change that caused it, delivered by the server job, with an idempotency key.
- **Append-only history.** Activity and readiness rows can't be updated or deleted (trigger). New facts are new rows.
- **Pinned versions.** Published pathway versions are frozen; enrollments point at the version the person started, so editing a pathway never rewrites anyone's history.
- **Workflows in the database.** Knowledge revisions move `draft → in_review → approved | rejected` (or back to draft) and the trigger refuses anything else. Words change only in a draft. Approval names the signed-in person (`approved_by` must equal them). A newer approval supersedes the old one. Effective dates and review dates are columns, not reminders in someone's head.
- **One open revision per record** (partial unique index), so two people can't race each other.
- **Named approvers, not roles, decide.** `knowledge_approvers` (organization, kind of record, person, optional sub-scope) plus `is_named_approver()`; the workflow trigger refuses approval or send-back by anyone else, however senior. Approvers can read and decide without edit rights. This is the shape for any sign-off a customer must be able to name: SOP approval in Vigilem, policy sign-off in government work.
- **Product content enters a customer's space through the customer's own approval.** A master template is copied into the tenant as ordinary records in review (`adopt_template()`, security invoker, so every policy and trigger applies to what it writes); the copy records its source so it's never adopted twice and later master versions can be offered. The same shape fits Vigilem's starter SOPs or a custom build's sample policies.
- **Edit drafts; move people on purpose.** Changes go into a draft version; publishing reaches people who start afterwards. Moving people already on it is an explicit, append-only row (`enrollment_moves`: who, when, from, to), and `enrollment_version()` reads the latest one, so the enrollment row and everything recorded against it never change. The same shape fits any versioned checklist people work through: a task book revision in Vigilem, a revised onboarding plan in custom work.
- **Progress is computed, never stored.** A journey's state (done, available, later) is a function of the pinned definition and the append-only events (`pathway_progress()`); there's no progress column to drift or to turn into a score. The same trigger that guards the event table enforces who may record what (self, mentor, leader) and refuses steps that aren't unlocked yet. Shared prerequisites (the church-wide foundations) are one enrollment reused by every role pathway, never repeated. This shape fits any staged qualification: a probie task book in Vigilem, a certification track in custom work.
- **The tenant decides who reads people's words.** Notes about a person carry who may read them as a tenant setting (`churches.note_readers`), checked in row-level security against the reader's relationship to that person (`enrollment_roles()`); the author always reads their own. Works for any customer with privacy rules about supervisor notes (Vigilem probie evaluations, HR-adjacent custom work).
- **Some facts only come from the system of record.** A background check can only be written with source Planning Center, never by a person (check constraint plus policy); people record only what they witnessed, with their name. A decision that depends on it (readiness) is refused in the database until it's complete. Same shape for certifications from a state registry in Vigilem.
- **Going live is a gate in the database, not a button in the app.** `launch_checklist()` computes each item from the tenant's own rows (structure, people, named approvers, published pathways, every taught document approved); `launch_church()` refuses until all are done and is the only way the status changes. Any customer onboarding with must-haves (a Vigilem department's go-live, a custom build's acceptance) fits this shape.
- **Show the blast radius before the change.** Pathway versions record the documents they teach (`knowledge_refs`); `knowledge_impact()` turns that into every step and how many people follow it now, read as the caller. Approvers see it before approving; afterwards a leader can notify the people serving with the document attached, and anyone who finished the lesson before the change sees it marked "Updated" (computed from approval time vs completion time, never stored). Same shape for an SOP change in Vigilem that affects task books.
- **What people read is a view.** `current_knowledge` (`security_invoker = true`, so the caller's policies still apply) picks the newest approved revision already in effect.
- **No score column can exist.** A test fails if any column named like score, rank, rating or percent appears. Product principles can be tested.
- Where: `0002`, `0005`, `0009`, `0010`. Tests: `integrity.test.js`, `knowledge.test.js`, `pathways.test.js`, `history.test.js`.

## 5. Modular product entitlements — *Not started*

MissionForm has no separately sold modules yet, so there is nothing to entitle and nothing has been built. When a product needs it, the shape that fits the patterns above is a tenant-scoped `entitlements` row (organization, module, from, until) checked by a `has_module(org, module)` helper inside the same RLS policies, so an unlicensed module's data is unreachable rather than merely hidden. Build it in the first product that sells modules (likely Vigilem), not here.

## 6. External API integration — *Read import built (Planning Center, MF-019 to MF-021); writes designed*

- **Authority split written down per field.** The external system owns identity, contact and schedules; we own our records. Never the other way round.
- **Identity map, never email.** `external_ids` keyed by provider, external organization, type and external ID, unique per local row.
- **One external organization, one tenant.** `unique (provider, external_org_id)` stops two tenants claiming the same organization.
- **Tokens apart and encrypted**, key outside the database, read only by the sync job (see 3).
- **Connecting is OAuth with PKCE, written by one function** (0025). `/api/auth/pco/connect` sends a church admin to Planning Center with a random state and PKCE verifier in a signed, ten-minute, path-scoped cookie; `/api/auth/pco/callback` checks the state, the same signed-in person and the age, exchanges the code, reads the organization from `/oauth/userinfo`, and encrypts the tokens (AES-256-GCM, `MF_TOKEN_KEY`, versioned) before they reach the database. The request still runs as the admin: `connect_planning_center()` is the only writer of `integration_secrets` from a request, checks `has_role(church_admin)` (second factor included), keeps one organization to one church, and refuses to switch organizations without a disconnect. Scopes are `openid people services` (MF-021 added `services`; a church connected before it connects again once, and the sync says so).
- **People are linked by Planning Center person ID, never by name or email.** The same person can be named differently in each system (in the development organization, Dana here is Daniel Reyes there); `external_ids` is the only link.
- **Read-only first.** `sync_runs.direction` is constrained to `read`. Writes need a migration and a founder decision before they're possible at all.
- **Writes are guarded moves, not commands** (MF-D-36, workflow cards only, not built yet). Store the external record's ID and the state we expect it in; re-read before every write and act only if it still matches; read back after. A mismatch is recorded as drift for an admin, never retried blindly. Creates check for an existing record first, because the API has no idempotency key. `docs/PLANNING_CENTER_WORKFLOWS.md` has the design.
- **Fetch outside, apply inside** (0026, MF-021). The server reads the external system as the signed-in admin, outside any database transaction, and hands the database one snapshot. `apply_planning_center_snapshot()` does every write, with the checks, in one transaction: identity links, mirrors of what the provider said, local rows, and the run's counts. So the rules are tested in `tests/db/` with a snapshot shaped like the provider's real responses, no network needed, and a half-fetched sync writes nothing.
- **Mirror what the provider said; link by ID; hold the rest for a person.** `planning_center_people` and `planning_center_teams` keep the last snapshot. A provider record links to a local one by external ID, or by an admin's hand. A same-name local record is never matched automatically: the provider record waits for the admin ("held") instead of becoming a duplicate. A provider team waits until an admin links it to a local team or creates one under a ministry (MF-D-29).
- **Map at the finest level the other system has; make coarser links defaults** (0027, MF-D-38). Planning Center positions map one by one to MissionForm roles; a team link only fills positions nobody has mapped. Every mapping is editable later, and any change re-applies the whole import and ends what nothing supports, so no change leaves stale rows. Links end (`unlinked_at`), they're never deleted.
- **An optional layer is a hidden default, not a nullable key** (0028, MF-D-39). A ministry's direct roles sit on one hidden `direct` team that follows the ministry's name, so every query, policy and foreign key through `serving_roles.team_id` keeps working; only the screens skip the layer.
- **Long admin pages are tabs, and every form remembers its tab.** Setup is Launch · Church · Ministries · People · Connections. Each form carries a hidden `tab`, and the action returns there (`tabOf()` in `setup/actions.ts`), so a save never drops the admin back at the top of a different screen. Bigger jobs (the Planning Center import) open as dialogs from their tab.
- **Fix-up happens in one place.** Every discrepancy an import can raise (unmapped positions, same-name people, duplicates to merge) is resolved in one dialog with a count on its button; nothing is a one-time choice.
- **Imported facts never become our decisions.** People on provider teams become `servings` (already serving), never enrollments; a queue lets leaders choose. The provider's background-check flag becomes a `safeguarding_records` row with source `planning_center`, added only when it changes.
- **Every run is recorded** with counts and per-request diagnostics (status, rate-limit headers, reasons), so "why didn't it sync?" has an answer.
- **Verify before building.** Capabilities are marked verified, secondary or to-verify (`PLANNING_CENTER_CAPABILITIES.md` in Studio OS); no screen depends on an unverified one.

**Standing rules make new versions, never edit old ones** (0019, MF-D-30). A rule that should reach many versioned things ("include this document in every First Impressions pathway") is stored as its own row and applied by writing new versions: the open draft if one exists, otherwise a new published version. People on an older version stay on it until someone moves them. Builds made later apply the rule to their first draft. Removing the rule stops future applications and changes nothing already built.

**Bulk decisions are many single decisions** (MF-D-30). "Approve all" runs the same per-row update as the single Approve button, inside a savepoint each, so every row passes the same triggers, carries the same name and date, and one refusal doesn't undo the rest. Anything that deserves its own reading (safeguarding, emergency, unfilled blanks) is held back unless the person says otherwise.

**Visibility follows the narrowest record** (0023, MF-D-33). Decide who sees a record at the level the decision is really about (a journey), not at a coarser level (a person). Everything tied to that record (progress, reflections, notes) inherits it through its policy, so one function, `can_see_enrollment()`, governs the lot. A privacy test matrix (`tests/db/privacy.test.js`) states each rule as a person who should and shouldn't see something.

**Organization status is enforced at the identity function** (0023). Suspension is a generic before-write trigger on every church table, added by a loop and checked by a test that fails for any new table without it. Termination is enforced where every access check starts, `my_person_id()`, so no policy can forget it.

**Fail closed on configuration** (0023). A missing security setting stops the app, as with a hosted database without its CA certificate; it never falls back to something weaker.

**Every check a person would do by hand is a CI step.** Database rules (`npm run test:db`), design rules (`npm run check:ui`), dependency audit, end-to-end flows with an accessibility scan and screenshots (`npm run test:e2e`), and restore (`scripts/restore-rehearsal.sh`).

**Least-privileged request login** (0024, MF-D-35). Requests reach the database through a login that owns nothing and holds nothing (`mf_app`); it can only SET ROLE to the request role, where row-level security applies. Losing the SET ROLE (RESET ROLE, a pooling bug) leaves a session that can do nothing, never one with owner rights. The app checks its own login at start and production refuses a privileged one. Migrations and system work use a separate owner login held only by CI.

**Privileges are a manifest, not provider defaults** (0024). Hosted providers grant broadly by default; column-level limits mean nothing next to a table-level grant. Revoke everything, grant exactly the intended set, turn default privileges off (globally for function EXECUTE, since per-schema defaults can only add), make the local shim reproduce the provider's defaults so tests see what production sees, and assert the result in tests and at every deploy.

**System work is recognised by the connection, not by a missing user** (0024). "No signed-in user" is not "MissionForm": a trigger on every church table refuses writes that are neither system work (`is_system()`: no SET ROLE in effect, not the app's login) nor signed in.

**Retention before erasure** (0024). Deleting a tenant waits out a retention period after termination, can only be done by MissionForm's own connection, and leaves a permanent, personal-data-free record of what was erased and when.

**Switching a sync on catches up** (0034, `pco_catch_up`). Turning a write on, or linking a record to a target, queues what the current state already implies, not only what happens next. Otherwise the first live test fails silently because the triggering event came before the switch. Test: `tests/db/planning-center-stages.test.js`.

**Move to a target state, forward only, one checked step at a time** (0034, `moveCard`). Queue "be at step X" (idempotent per X), not "move one step"; the worker reads where the record is, does nothing if it's already there or past, and reads back after every step, stopping for an admin if it didn't move as expected.

**A sensitive result is readable by one named person, enforced by the database** (0034, `planning_center_background_checks`). Everyone else gets a derived state that says who has it ("with the safeguarding lead"), never the result. Admins included.

## 7. Database migrations and version control — *Proven*

- Numbered SQL files, applied in order by `scripts/db-reset.sh`; never edited once merged to `main` (`0004` and `0005` change behaviour by replacing functions and policies in a new file).
- **A shim makes Supabase-specific SQL run on stock Postgres**, so CI needs only a Postgres service container.
- **Fixtures as numbered files, each loaded once by name** (`supabase/fixtures/`): local resets load them all; hosted development deploys record each in the same ledger, so fixture data added after the first load still arrives.
- **Fictional seed with fixed IDs**, including a row in every tenant table for the second tenant, so isolation tests always have something to fail on.
- **The approved prototype is checksummed in CI.** The experience reference can't drift silently.
- **Hosted deploys go through CI with a checksum ledger** (`scripts/deploy-db.mjs`, ported from Studio OS): `ops.migrations` records each applied file's SHA-256; an applied file that changed stops the run. Fixture data is loaded once, only where `MF_ENVIRONMENT=development`. Every deploy ends with isolation checks run on the hosted database itself, in a transaction that is always rolled back. *Rehearsed against a Supabase-shaped local database; first hosted run pending.*

## 8. Automated testing — *Proven*

- **Policy tests run as real roles.** `as('dana', fn)` opens a transaction as that fictional person (with a chosen `aal`), runs the test, and rolls back. No mocks between the test and the database.
- **Tests that guard the rules, not just the features:** new table without RLS, unlisted table, score column, cross-tenant write on any table.
- **End-to-end flows in a real browser** (Playwright with system Chrome) as several people in turn: author, approver, volunteer, other tenant's admin. Run by hand so far; not yet in CI.
- CI order: prototype checksum → database tests → typecheck → production build.

## 9. Preview, staging and production separation — *Development database created (Supabase `missionform-dev`, own organization, free plan); nothing else deployed*

- **One Supabase project and one Vercel project per environment, per product.** Development (fictional data, previews), then production. A staging environment is added only when a customer's data exists to protect.
- **Never share a database across environments or across products.** Preview deployments point at the development database only. MissionForm's production database is MissionForm's alone. Studio OS, Vigilem and custom builds each get their own.
- **Customer isolation inside a product is row-level security** (one database, many churches, per Directive 001). A customer that contractually needs its own database gets its own production project, same code, no fork.
- **Migrations deploy from `main` through CI**, never by hand against production (the Studio OS pattern, D-45).
- **Production refuses development sign-in by construction** (see 2).
- **Each product gets its own Supabase organization**, so billing, plan and access stay separate (MissionForm's is "MissionForm"). Supabase's Data API (PostgREST) is switched off: the app talks to Postgres directly as the signed-in person, so there is no second door to the data to secure.
- **The deploy script refuses any environment but development** while it carries fictional data; a pilot or production deploy will be a separate, data-free path.

## 10. Reusable UI components — *Proven for MissionForm; not shared*

- **Product frame, tenant identity.** The product owns layout, type, neutrals and navigation (`--mf-*` tokens); the tenant's colour takes the accent role only, and the product colour shows where no tenant is in view (MF-D-22). The prototype's component classes stay, aliased onto the tokens, so nothing was rebuilt to restyle it.
- **Tenant images are kept with the tenant and served through the app.** Logos live in `church_logos` (raster only: SVG can carry script; size-capped; magic bytes checked on upload), served by a route that queries as the signed-in member and sends `nosniff` and a locked-down CSP. The URL carries the upload time, so a new logo is never served from cache.
- **Tenant colours are made safe, not trusted.** `src/lib/brand.ts` picks charcoal or white for text on the accent (one always reaches 4.5:1) and darkens or lightens accent-coloured words until they pass AA on the page, in light and dark. Any product that lets customers pick colours (Vigilem department branding, custom builds) needs the same guard.
- **Tenant colour as CSS variables set on the tenant wrapper,** so derived colours follow the tenant instead of the page root. A computed-style check in the browser caught the bug the first version had.
- **Plain-language errors.** Database refusals are translated once (`plain()` in `knowledge/actions.ts`) into sentences a volunteer can act on; codes never reach the screen.
- Each product line keeps its own design system (fire service vs church), so these components are a reference for structure, not a package to import.

---

## Planning Center architecture lessons for Vigilem Core

When a finding changes a proposed Vigilem relationship or decision, update the [Vigilem architecture whiteboard](VIGILEM-WHITEBOARD.md) alongside its evidence here.

Whenever MissionForm work reveals how Planning Center connects its products, update this section in the same pull request. Record observable behavior, the evidence, and the design decision it informs for Vigilem. Cite official documentation or a reproducible Riverbend test with fictional records. Label each observation **Documented**, **Observed**, or **Open**. Keep proposed Vigilem designs distinct from proven MissionForm patterns.

| Investigate in Planning Center | Record for Vigilem |
|---|---|
| Follow the same person across People, Services and Groups. Record the identifiers each API returns, which fields follow the person, and which belong to a membership, team assignment or workflow card. Trace edits, duplicates, merges and removal from one team. | Decide which fields belong to a persistent person, a department membership, or an app-specific assignment. Use a firefighter serving two departments as the test case. Record who may change each field and what history survives departure. |
| Map organization, campus, product, team, group, position and assignment as relationships. Identify which are shared, product-specific, optional or many-to-many. Check how product activation, roles and permissions affect visibility. | Map department, station, company, shift, role and qualification. Show how UnitID, AreaID and Proving Ground reference the same department membership while VISURA reports only what the viewer may see. |
| Trace one API operation from church authorization through scopes, organization binding, token storage and renewal, resource lookup, read or write, response and audit record. Capture resource relationships, pagination, rate limits and versioning when encountered. | Define the department boundary for each call, the owning module, stable IDs, permission checks and how another module consumes the result. Document what happens after revocation or partial failure. |
| Trace one workflow card from enrollment to step completion. Test each sync direction separately. Identify who owns the transition, how changes are detected, and what happens on retry, duplicate delivery, delay or conflicting edits. | Trace a probationary firefighter completing a Proving Ground qualification through to their Roster record and VISURA readiness view. Identify the authoritative record, downstream updates and evidence needed to explain or correct the result. |

**Starting observation.** The Riverbend test workspace displayed a successful connection to the Planning Center organization named Vigilem Church while its MissionForm display name was Storyside. The founder deliberately chose all three names to identify the workspace, branding and external organization at a glance. Record tenant and provider organization identifiers separately from editable display names. The setup screen confirms authorization. Card creation, advancement and reverse synchronization each require separate evidence.

**For each finding**, capture the question, source or test, observed identifiers and behavior, proposed Vigilem application, tradeoff, and next unresolved question. Keep credentials and personal data out of examples. Revisit earlier entries when later evidence changes a conclusion.

---

*Update this file when a pattern is proven, changed or retired, in the same pull request as the code. Keep entries short and point to the code and the test.*
