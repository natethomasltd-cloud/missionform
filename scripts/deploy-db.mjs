#!/usr/bin/env node
// Applies MissionForm to a hosted Supabase Postgres, loads the fictional churches once, optionally links a
// Supabase Auth account to one fictional person, then proves the security model holds on that database.
// Ported from Studio OS's deploy (D-45); see docs/PATTERNS.md §7 and §9.
//
//   DATABASE_URL       session-pooler connection string (secret; supplied by CI, never printed)
//   DATABASE_CA_CERT   the provider's CA certificate, PEM (public). Required for any non-local host.
//   MF_ENVIRONMENT     must be "development". The fictional churches are never loaded anywhere else.
//   LINK_EMAIL         optional: an existing, confirmed Supabase Auth user to link...
//   LINK_AS            ...to this fictional person: dana, ben, maria, jordan, elena or sam, or the exact name of one
//                      person in the Riverbend test church (for example someone brought in from Planning Center)
//
// Verification runs inside a transaction that is always rolled back, so it leaves nothing behind.

import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Secrets pasted into a settings page often carry a trailing space or line break; Postgres would read it as part of the database name.
const url = process.env.DATABASE_URL?.trim();
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
if (process.env.MF_ENVIRONMENT !== 'development') { console.error('MF_ENVIRONMENT must be "development". This script loads fictional churches and is not for pilot or production databases.'); process.exit(1); }
const host = new URL(url).hostname;
const local = ['localhost', '127.0.0.1', '::1'].includes(host);
const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n').trim();
if (!local && !ca) { console.error('DATABASE_CA_CERT is required for a hosted database (TLS is verified, never skipped)'); process.exit(1); }

const client = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ''), ssl: ca ? { ca, rejectUnauthorized: true } : undefined });
const sha = (s) => createHash('sha256').update(s).digest('hex');
const log = (...a) => console.log(...a);
let failures = 0;
const check = (ok, label, detail = '') => { log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`); if (!ok) failures += 1; };

// The fictional people (supabase/seed.sql). Their user_id is cleared on hosted databases until linked.
const PEOPLE = {
  dana: '20000000-0000-4000-8000-000000000001', ben: '20000000-0000-4000-8000-000000000002',
  maria: '20000000-0000-4000-8000-000000000003', jordan: '20000000-0000-4000-8000-000000000004',
  elena: '20000000-0000-4000-8000-000000000005', sam: ['20000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000007'],
};
const CHURCH = { riverbend: '10000000-0000-4000-8000-000000000001', cedar: '10000000-0000-4000-8000-000000000002' };

await client.connect();
const one = async (sql, p = []) => (await client.query(sql, p)).rows[0];

// ---------- Preflight ----------
const pre = await one(`select to_regclass('auth.users') is not null users, exists (select 1 from pg_roles where rolname = 'authenticated') authn,
  to_regclass('public.churches') is not null has_app, to_regclass('ops.migrations') is not null has_ledger, current_setting('server_version') ver`);
if (!pre.users || !pre.authn) { console.error('This database has no auth.users or authenticated role. Is it a Supabase project?'); process.exit(1); }
if (pre.has_app && !pre.has_ledger) { console.error('MissionForm tables exist but there is no migration ledger. Refusing to guess what was applied.'); process.exit(1); }
log(`Connected over ${ca ? 'verified TLS' : 'local socket'} · Postgres ${pre.ver}`);

// ---------- Migrations (checksum ledger) ----------
await client.query(`create schema if not exists ops;
  revoke all on schema ops from public;
  do $$ begin execute 'revoke all on schema ops from anon, authenticated'; exception when undefined_object then null; end $$;
  create table if not exists ops.migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now());`);
const applied = new Map((await client.query(`select name, sha256 from ops.migrations`)).rows.map((r) => [r.name, r.sha256]));
const dir = join(root, 'supabase/migrations');
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  const sql = readFileSync(join(dir, f), 'utf8');
  const name = `migrations/${f}`;
  if (applied.has(name)) {
    if (applied.get(name) !== sha(sql)) { console.error(`${name} changed after it was applied. Add a new migration instead.`); process.exit(1); }
    continue;
  }
  await client.query('begin');
  try {
    await client.query(sql);
    await client.query(`insert into ops.migrations (name, sha256) values ($1, $2)`, [name, sha(sql)]);
    await client.query('commit');
    log(`applied ${name}`);
  } catch (e) { await client.query('rollback'); console.error(`${name} failed: ${e.message}`); process.exit(1); }
}

// ---------- Fictional churches (once) ----------
// The local seed creates its own auth users; a hosted project's auth.users belongs to Supabase Auth, so that
// statement is skipped and people start unlinked.
const SEED = 'seed/fictional-churches';
if (!applied.has(SEED) && !(await one(`select 1 x from churches where id = $1`, [CHURCH.riverbend]))) {
  const raw = readFileSync(join(root, 'supabase/seed.sql'), 'utf8');
  const withoutAuth = raw.replace(/insert into auth\.users[\s\S]*?;\n/, '');
  if (withoutAuth === raw) { console.error('Could not find the auth.users insert in seed.sql; refusing to load it into a hosted project.'); process.exit(1); }
  await client.query('begin');
  try {
    await client.query(withoutAuth);
    await client.query(`update people set user_id = null where email like '%.test'`);
    await client.query(`insert into ops.migrations (name, sha256) values ($1, $2)`, [SEED, sha(raw)]);
    await client.query('commit');
    log('loaded the fictional churches (Riverbend, Cedar Hill)');
  } catch (e) { await client.query('rollback'); console.error(`fictional churches failed: ${e.message}`); process.exit(1); }
}

// ---------- Fictional fixtures added after the first load (each once, by name) ----------
const fixtures = join(root, 'supabase/fixtures');
for (const f of readdirSync(fixtures).filter((f) => f.endsWith('.sql')).sort()) {
  const sql = readFileSync(join(fixtures, f), 'utf8');
  const name = `fixtures/${f}`;
  if (applied.has(name)) continue;
  await client.query('begin');
  try {
    await client.query(sql);
    await client.query(`insert into ops.migrations (name, sha256) values ($1, $2)`, [name, sha(sql)]);
    await client.query('commit');
    log(`loaded ${name}`);
  } catch (e) { await client.query('rollback'); console.error(`${name} failed: ${e.message}`); process.exit(1); }
}

// ---------- Link a Supabase Auth account to a fictional person ----------
const email = process.env.LINK_EMAIL?.trim().toLowerCase();
const as = process.env.LINK_AS?.trim().toLowerCase();
if (email || as) {
  if (!email || !as) { console.error('Set both LINK_EMAIL and LINK_AS (dana, ben, maria, jordan, elena, sam, or a person’s exact name).'); process.exit(1); }
  let target = PEOPLE[as];
  if (!target) {
    // Anyone else by exact name, in the fictional Riverbend church only, and only if the name is unique there.
    const named = (await client.query(`select id from people where church_id = $1 and archived_at is null and lower(btrim(display_name)) = $2`,
      [CHURCH.riverbend, process.env.LINK_AS.trim().toLowerCase()])).rows;
    if (named.length !== 1) { console.error(`No single person named "${process.env.LINK_AS.trim()}" in the Riverbend test church.`); process.exit(1); }
    target = named[0].id;
  }
  const users = (await client.query(`select id, email_confirmed_at from auth.users where lower(email) = $1`, [email])).rows;
  if (users.length !== 1) { console.error('No single Supabase Auth user has that email. Invite or create the user in Supabase first.'); process.exit(1); }
  if (!users[0].email_confirmed_at) { console.error('That user’s email is not confirmed yet.'); process.exit(1); }
  await client.query('begin');
  await client.query(`update people set user_id = null where user_id = $1`, [users[0].id]);        // one fictional identity per account
  for (const pid of [target].flat()) await client.query(`update people set user_id = $1 where id = $2`, [users[0].id, pid]);
  await client.query('commit');
  log(`linked that account to the fictional person "${process.env.LINK_AS.trim()}"`);
}

// ---------- The app's least-privileged login (0024) ----------
// mf_app can only act as a signed-in person. Its password comes from the MF_APP_DB_PASSWORD secret, never the
// repository; the app's DATABASE_URL uses it (on Supabase's pooler the user name is mf_app.<project ref>).
if (process.env.MF_APP_DB_PASSWORD?.trim()) {
  const pw = process.env.MF_APP_DB_PASSWORD.trim();
  if (pw.length < 24) { console.error('MF_APP_DB_PASSWORD must be at least 24 characters.'); process.exit(1); }
  await client.query(`alter role mf_app with login password ${client.escapeLiteral(pw)}`);
  log('mf_app can log in (password from MF_APP_DB_PASSWORD)');
} else log('MF_APP_DB_PASSWORD not set: mf_app stays unable to log in; the app still uses the connection it has');

// ---------- Verification (rolled back) ----------
await client.query('begin');
try {
  const tables = (await client.query(`select c.relname, c.relrowsecurity rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' order by 1`)).rows;
  const noRls = tables.filter((t) => !t.rls).map((t) => t.relname);
  check(noRls.length === 0, `row-level security on all ${tables.length} public tables`, noRls.join(', '));

  // Independent security review (0024): privileges are exactly the intended ones, even on Supabase.
  const anonT = (await client.query(`select count(*)::int n from information_schema.role_table_grants where grantee in ('anon', 'PUBLIC') and table_schema = 'public'`)).rows[0].n;
  check(anonT === 0, 'anon and everyone hold no table privileges');
  const anonF = (await client.query(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`)).rows[0].n;
  check(anonF === 0, 'anon can call no function', `${anonF} callable`);
  const wide = (await client.query(`select string_agg(table_name || ':' || privilege_type, ', ') s from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public'
    and (privilege_type in ('DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER') or (privilege_type = 'UPDATE' and table_name in ('churches', 'enrollments', 'knowledge_approvers', 'integration_connections')))`)).rows[0].s;
  check(!wide, 'signed-in people have no delete, and only column-level updates where intended', wide ?? '');
  const app = (await client.query(`select rolsuper, rolbypassrls, rolinherit, (select count(*)::int from pg_class c where c.relowner = r.oid) owns from pg_roles r where rolname = 'mf_app'`)).rows[0];
  check(!!app && !app.rolsuper && !app.rolbypassrls && !app.rolinherit && app.owns === 0, 'mf_app exists with no privileges of its own');

  const setUser = async (role, claims) => {
    await client.query(`set local role ${role}`);
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
  };
  const visible = async () => {
    const seen = [];
    for (const t of tables) {
      await client.query('savepoint v');
      try { const r = await one(`select count(*)::int n from public.${t.relname} where ${t.relname === 'templates' || t.relname === 'template_versions' ? 'false' : 'true'}`); if (r.n > 0) seen.push(`${t.relname}:${r.n}`); await client.query('release savepoint v'); }
      catch { await client.query('rollback to savepoint v'); }
    }
    return seen;
  };

  await setUser('anon', { role: 'anon' });
  let seen = await visible();
  check(seen.length === 0, 'signed-out visitors read nothing', seen.join(', '));
  await client.query('reset role');

  await setUser('authenticated', { sub: randomUUID(), role: 'authenticated', aal: 'aal2' });
  seen = await visible();
  check(seen.length === 0, 'a signed-in stranger with no church reads nothing', seen.join(', '));
  await client.query('reset role');

  // Throwaway accounts for Dana (Riverbend admin) and Elena (Cedar Hill admin), inside this rolled-back transaction.
  const [a, b] = [randomUUID(), randomUUID()];
  for (const [id, pid] of [[a, PEOPLE.dana], [b, PEOPLE.elena]]) {
    await client.query(`insert into auth.users (id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')`, [id, `verify-${id.slice(0, 8)}@example.invalid`]);
    await client.query(`update people set user_id = null where id = $1`, [pid]);
    await client.query(`update people set user_id = $1 where id = $2`, [id, pid]);
  }
  const TENANT = ['pathway_includes', 'church_logos', 'shadow_plans', 'journey_notes', 'safeguarding_records', 'procedure_updates', 'update_acknowledgments', 'enrollment_responses', 'reflections', 'enrollment_moves', 'template_adoptions', 'knowledge_approvers', 'campuses', 'ministries', 'teams', 'serving_roles', 'people', 'church_memberships', 'knowledge_records', 'knowledge_revisions',
    'pathways', 'pathway_versions', 'enrollments', 'activity_events', 'readiness_confirmations', 'integration_connections', 'external_ids', 'sync_runs', 'audit_log'];

  await setUser('authenticated', { sub: a, role: 'authenticated', aal: 'aal2' });
  const leaks = [];
  for (const t of TENANT) { const r = await one(`select count(*)::int n from ${t} where church_id = $1`, [CHURCH.cedar]); if (r.n) leaks.push(`${t}:${r.n}`); }
  check(leaks.length === 0, `Riverbend's admin sees no Cedar Hill row in any of ${TENANT.length} tenant tables`, leaks.join(', '));
  await client.query('savepoint w');
  const wrote = await client.query(`insert into ministries (church_id, name) values ($1, 'should fail')`, [CHURCH.cedar]).then(() => true, () => false);
  await client.query('rollback to savepoint w');
  check(!wrote, 'Riverbend’s admin cannot write into Cedar Hill');
  const upd = await client.query(`update churches set name = 'hijack' where id = $1`, [CHURCH.cedar]);
  check(upd.rowCount === 0, 'Riverbend’s admin cannot change Cedar Hill');
  await client.query('savepoint s');
  const secret = await client.query(`select * from integration_secrets`).then(() => true, () => false);
  await client.query('rollback to savepoint s');
  check(!secret, 'Planning Center tokens are unreadable by a signed-in admin');
  await client.query('savepoint d');
  const deleted = await client.query(`delete from people where church_id = $1`, [CHURCH.riverbend]).then(() => true, () => false);
  await client.query('rollback to savepoint d');
  check(!deleted, 'an admin cannot hard-delete people in their own church (archive instead)');
  await client.query('reset role');

  await setUser('authenticated', { sub: a, role: 'authenticated', aal: 'aal1' });
  await client.query('savepoint m');
  const noMfa = await client.query(`insert into ministries (church_id, name) values ($1, 'needs second factor')`, [CHURCH.riverbend]).then(() => true, () => false);
  await client.query('rollback to savepoint m');
  check(!noMfa, 'an admin without the second factor cannot change their own church');
  await client.query('reset role');

  await setUser('authenticated', { sub: b, role: 'authenticated', aal: 'aal2' });
  const churches = (await client.query(`select id from churches`)).rows.map((r) => r.id);
  check(churches.length === 1 && churches[0] === CHURCH.cedar, 'Cedar Hill’s admin sees only Cedar Hill');
  await client.query('reset role');
} finally {
  await client.query('rollback');
}
await client.end();
log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
