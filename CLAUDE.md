# MissionForm — instructions for engineering agents

MissionForm is a multi-church platform: **Ministry Knowledge** (a church's approved "how we do things here") and **Ministry Playbook** (role readiness built on that knowledge). The plan, tasks, acceptance criteria and evidence live in Studio OS, workspace key `MF` (`natethomasltd-cloud/studio-os`, `products/missionform/`). Task references in commits use `MF-nnn`.

## Read first

- `docs/DIRECTIVE.md` — what the founder authorized and the constraints on it.
- `docs/DECISIONS.md` — decision log. A decision changes only through a new entry that supersedes it.
- `docs/PATTERNS.md` — engineering patterns this codebase has proven. Update it in the same pull request when a pattern is proven, changed or retired. Record; don't extract into shared libraries.
- `docs/DESIGN_STANDARD.md` — **MF-DES-001**, the founder's design standard for every MissionForm screen. Read it before any interface work, use the `--mf-*` tokens in `src/app/tokens.css`, and run its visual acceptance check. Material deviations need founder approval.
- `reference/riverbend/index.html` — the approved prototype. It is the experience reference: don't change it, and don't change the experience it shows without founder approval. Its checksum is in `reference/riverbend/SHA256`.
- `docs/PROTOTYPE_AUDIT.md` — every screen, flow, data shape and rule in the prototype, mapped to the task that delivers it. Move rows to Built in the same pull request that ships them.

## Rules that don't bend

- **The database is the security boundary.** Every table has row-level security. Every tenant table carries `church_id`, and foreign keys include it. Every new table goes into `tests/db/isolation.test.js` (the first test fails until you do).
- **Never edit an applied migration.** Add a new numbered file in `supabase/migrations/`. Until the first pilot database exists, "applied" means merged to `main`.
- **Query as the signed-in person.** Use `withUser()` from `src/lib/db.ts`. There is no privileged query path in request code. The app logs in as `mf_app` (0024), never the owner or a superuser.
- **Least privilege.** Every new table and function starts with no privileges (Supabase's defaults are revoked). Grant exactly what signed-in people need in the same migration; never grant to `anon` or `public`; prefer column-level `update (...)` over table-wide update; never grant delete. `tests/db/privileges.test.js` and the deploy checks fail otherwise.
- **History never moves.** Approved knowledge revisions, published pathway versions, activity events and readiness confirmations are immutable. New facts are new rows.
- **No scores.** Nothing measures or ranks spiritual maturity, people or volunteers. Readiness is a person's decision, recorded with their name and date.
- **Starter content is not approved content.** Theological, operational, safeguarding and emergency content needs a named church approver before volunteers see it. AI output is always a draft.
- **Planning Center:** read-only, except workflow cards, which MissionForm creates and moves (MF-D-36, `docs/PLANNING_CENTER_WORKFLOWS.md`), and shadow-Sunday plan entries, which it adds and declines (MF-D-42). Both are switched on per church, go through the outbox (0031), are idempotent, guarded by what MissionForm expects to find, and never deleted. Match on Planning Center IDs, never email alone; never build on a capability not yet verified against the fictional development organization.
- **Fictional data only.** No real church, person, Planning Center organization or credential without the founder's written authorization. No paid services or deploys without founder approval.
- **Branding is configuration.** Church names, colours and logos come from the `churches` row. "Built with MissionForm" stays discreet.
- **No secrets** in code, tests, logs, prompts or commits.
- **Don't claim tests passed unless you ran them.** Paste the real output.

## Commands

- `npm run db:reset` — rebuild the local dev database (shim, migrations, fictional seed).
- `npm run test:db` — rebuild the test database and run the isolation and integrity tests.
- `npm run typecheck`, `npm run build`, `npm run check:ui` (MF-DES-001 guard).
- `npm run test:e2e` — end-to-end flows, WCAG 2.1 AA scan and screenshots of every main screen (dev server, fictional seed; locally set `PW_CHROME` to a Chrome binary if Playwright's browser isn't installed).
- `scripts/restore-rehearsal.sh` — dump, restore and compare a database (`docs/RECOVERY.md`).
- `npm run dev` with `.env.local` from `.env.example` — sign in as a fictional person at `/sign-in` (development only; impossible in production builds).

Local Postgres: `postgresql://studio:studio@localhost:5432/missionform_dev`. `supabase/local/000_supabase_shim.sql` recreates the parts of Supabase the migrations use; it is never applied to a real Supabase project.
