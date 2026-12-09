# Backup, restore and disaster recovery

Status 2026-12-08 (OVERWATCH review 001). MissionForm has one hosted database, the **development** database (Supabase `missionform-dev`, free plan), holding fictional churches only. There is no pilot or production database yet: paid hosting starts when a pilot church is named (F-04), and MF-024 turns this page into the pilot runbook.

## What protects us today

- **The repository is the source of truth for structure.** Every table, policy, trigger and function comes from `supabase/migrations/`, applied in order and never edited once merged. The fictional seed and fixtures are in `supabase/seed.sql` and `supabase/fixtures/`.
- **The development database can be rebuilt from nothing** with the CI deploy (`scripts/deploy-db.mjs`), which also proves isolation on the rebuilt database. Its data is fictional, so losing it loses nothing real.
- **Restore is rehearsed on every pull request.** `scripts/restore-rehearsal.sh` dumps the fictional database, restores it into a new one, and fails unless every table's row count, every row-level security policy, every trigger and function match and row-level security is still on for every church table.

## Restoring the development database

1. Run the CI workflow on `main` (Actions → CI → Run workflow). It applies every migration and verifies isolation.
2. If the database itself is gone, create a new Supabase project in the MissionForm organization, put its connection string and CA certificate in the `development` environment secrets (`MF_DEV_DATABASE_URL`, `SUPABASE_CA_CERT`) and in Vercel (`DATABASE_URL`, `DATABASE_CA_CERT`), then run step 1.
3. Sign in as each fictional person and check the volunteer, leader and admin views (the e2e suite does the same in CI).

## Before the pilot (MF-024, needs F-04)

These are decided and tested before any real church's data exists:

- **Backups the provider takes,** on the paid plan, and how far back they go. Confirm the plan's daily backup and point-in-time recovery options when F-04 is decided; nothing here assumes them.
- **Recovery targets:** how much data the pilot church could lose (RPO) and how long it could be without MissionForm (RTO). Proposed starting point, to confirm with the founder: RPO 24 hours or less, RTO one working day.
- **A restore test against the pilot database's own backup,** into a separate project, using `scripts/restore-rehearsal.sh` to compare, recorded as MF-024 evidence. Repeat it quarterly and after any major migration.
- **Who does what** if the pilot database is lost or corrupted, including telling the church, in plain words, what happened and what was restored.
- **Termination and erasure** (0024): a terminated church's records, audit history included, are kept for 30 days before they can be erased; only MissionForm's own connection can erase, and `church_erasures` keeps a permanent record (no personal data) of each erasure.
- **A church's own export** (MF-035), so a church never depends on MissionForm alone for its records.
