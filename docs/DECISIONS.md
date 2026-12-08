# Decision log

A decision changes only through a new entry that supersedes it.

| # | Decision | Why | Status |
|---|---|---|---|
| MF-D-01 | **Own repository.** MissionForm code lives here; Studio OS tracks the plan and evidence in workspace `MF` (Studio OS D-47). | Founder decision F-02, 2026-12-07 | Accepted |
| MF-D-02 | **Founder time is split equally between MissionForm, UnitID and AreaID**, a third each (recorded in Studio OS as D-48). | Founder decision F-01, 2026-12-07 | Accepted |
| MF-D-03 | **Stack:** Next.js on Vercel, Supabase Postgres (database, auth, storage), one background sync job. Same patterns as Studio OS so engineering and review carry over. | Directive 001 architecture; managed, no microservices | Proposed |
| MF-D-04 | **Church isolation in the database.** Every tenant row carries `church_id`; composite foreign keys include it; row-level security on every table; the app queries as the signed-in person (`withUser`). | Directive 001 WS7; one security boundary, tested once | Proposed |
| MF-D-05 | **Contextual permissions.** Roles are church-wide or scoped to a ministry (`has_role`, `has_ministry_role`). A ministry leader acts only on their ministry's pathways, enrollments and readiness. | Directive 001 WS7 | Proposed |
| MF-D-06 | **Pinned history.** Enrollments pin a published pathway version; published versions are frozen; approved knowledge revisions are immutable and superseded by newer ones; activity and readiness are append-only. | Directive 001 WS3, WS4 | Proposed |
| MF-D-07 | **Readiness is human.** No score, rank, rating or percentage column exists; a test enforces it. | Directive 001 philosophy | Proposed |
| MF-D-08 | **Planning Center tokens are stored apart** (`integration_secrets`), encrypted with a key outside the database, unreadable by any signed-in user; only the server's sync job reads them. | Directive 001 WS5 | Proposed |
| MF-D-09 | **Development sign-in uses fictional people** and is impossible in production builds. Invitation-only Supabase Auth with a second factor for admins and staff replaces it in MF-004. | Build and review without real accounts | Proposed |
| MF-D-10 | **Knowledge approval runs in the database.** Revisions move draft → in review → approved, rejected or back to draft; the trigger refuses every other step, words change only in a draft, approval names the signed-in person, one open revision per record. Volunteers read the `current_knowledge` view: newest approved revision already in effect. | Directive 001 WS4; MF-010 | Proposed |
| MF-D-11 | **Views over tenant data use `security_invoker = true`,** so the caller's row-level security still applies. | Isolation must not depend on who created the view | Proposed |
| MF-D-12 | **Reusable patterns are recorded, not extracted.** `docs/PATTERNS.md` records what this codebase has proven, with code and test references; nothing becomes a shared library until a second product needs it. | Founder direction, 2026-12-08 | Accepted |
| MF-D-13 | **MF-DES-001 is the design standard for the whole platform.** The volunteer onboarding and weekend recap screens in `reference/design/` are canonical; tokens live in `src/app/tokens.css`; visual consistency is part of acceptance and release review. How it applies to the Riverbend shell and church colours is open (see `docs/DESIGN_STANDARD.md`). | Founder directive, 2026-12-08 | Accepted |
| MF-D-14 | **Development database:** Supabase project `missionform-dev` (East US, North Virginia) in its own "MissionForm" organization on the free plan; sign-ups off, TOTP on, Data API off, RLS on new tables. Migrations and fictional churches deploy only from CI on `main` (`deploy-dev-db`), with isolation verified on every run. | Founder created the project, 2026-12-08; F-04 (paid hosting) still open | Accepted |
