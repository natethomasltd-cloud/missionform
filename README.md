# MissionForm

Ministry Knowledge and Ministry Playbook: help churches prepare the people who prepare the way.

One codebase, one Postgres database, every church sealed off by row-level security. Development uses two fictional churches, Riverbend and Cedar Hill; nothing here touches a real church.

```bash
cp .env.example .env.local
npm install
npm run db:reset      # local Postgres: shim, migrations, fictional seed
npm run test:db       # isolation and integrity tests
npm run dev           # http://localhost:3000/sign-in — pick a fictional person
```

| Path | What it is |
|---|---|
| `supabase/migrations/` | 0001 tenancy, 0002 knowledge and pathways, 0003 Planning Center |
| `supabase/seed.sql` | Two fictional churches, six fictional people (one belongs to both) |
| `tests/db/` | Cross-church isolation for every table; roles, approvals, pinned history, no scores |
| `src/lib/db.ts` | The only way to query: as the signed-in person |
| `reference/riverbend/` | The approved prototype, frozen |
| `docs/` | Authority, decisions |

Engineering rules: `CLAUDE.md`. Plan and tasks: Studio OS workspace `MF`.
