// Independent security review (9 Dec 2026; 0024, MF-D-35): adversarial tests for each reported finding.
// The local Supabase shim grants everything to anon and authenticated by default, as Supabase does, so these run
// against the same privileges the hosted database has.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const DB = process.env.TEST_DATABASE ?? 'missionform_test';
const sign = async (q, sub, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, aal, role: 'authenticated' })]); };
const DANA = '00000000-0000-4000-8000-000000000001', BEN = '00000000-0000-4000-8000-000000000002';

// A connection as the app's own login, mf_app, the way withUser() makes one.
async function asApp(fn) {
  const admin = new pg.Client({ connectionString: `postgresql://studio:studio@localhost:5432/${DB}` });
  await admin.connect(); await admin.query(`alter role mf_app with login password 'mf_app'`); await admin.end();
  const c = new pg.Client({ connectionString: `postgresql://mf_app:mf_app@localhost:5432/${DB}` });
  await c.connect();
  try { await c.query('begin'); return await fn(async (sql, p) => (await c.query(sql, p)).rows, async (sql, p) => { await c.query('savepoint t'); try { await c.query(sql, p); await c.query('release savepoint t'); return { ok: true }; } catch (e) { await c.query('rollback to savepoint t'); return { ok: false, error: e.message }; } }); }
  finally { await c.query('rollback').catch(() => {}); await c.end(); }
}

test('finding 1: RESET ROLE from the app’s login gives back nothing, not owner rights', () => asApp(async (q, attempt) => {
  const [r] = await q(`select rolsuper, rolbypassrls, rolinherit from pg_roles where rolname = 'mf_app'`);
  assert.deepEqual(r, { rolsuper: false, rolbypassrls: false, rolinherit: false });
  assert.equal((await q(`select count(*)::int n from pg_class c join pg_roles o on o.oid = c.relowner where o.rolname = 'mf_app'`))[0].n, 0, 'mf_app owns nothing');
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: DANA, aal: 'aal2' })]);
  assert.ok((await q(`select count(*)::int n from people`))[0].n > 0, 'as a signed-in person, row-level security applies');
  await q(`reset role`);
  for (const t of ['churches', 'people', 'enrollments', 'knowledge_records', 'audit_log', 'integration_secrets']) {
    const r2 = await attempt(`select count(*) from ${t}`);
    assert.equal(r2.ok, false, `after RESET ROLE, ${t} must be unreadable`); assert.match(r2.error, /permission denied/);
  }
  assert.equal((await attempt(`update churches set status = 'live'`)).ok, false);
  assert.equal((await attempt(`select has_role($1, array['church_admin'])`, [CHURCH.riverbend])).ok, false, 'and no functions');
}));

test('finding 1: signed-in people can change only the columns they are meant to, even with Supabase’s default grants', () => as('owner', async (q) => {
  await sign(q, DANA);
  const status = await q.try(`update churches set status = 'live' where id = $1`, [CHURCH.riverbend]);
  assert.equal(status.ok, false, 'an admin cannot change their church’s status'); assert.match(status.error, /permission denied/);
  assert.equal((await q.try(`update churches set slug = 'taken' where id = $1`, [CHURCH.riverbend])).ok, false, 'or its address');
  assert.equal((await q.try(`update churches set name = 'Riverbend Church' where id = $1`, [CHURCH.riverbend])).ok, true, 'but can rename it');
  await sign(q, BEN);
  const moved = await q.try(`update enrollments set person_id = $2 where id = $1`, [ID.jordanEnrollment, PERSON.ben]);
  assert.equal(moved.ok, false, 'a leader cannot move a journey to another person'); assert.match(moved.error, /permission denied/);
  assert.equal((await q.try(`update enrollments set pathway_version_id = pathway_version_id where id = $1`, [ID.jordanEnrollment])).ok, false, 'or change its version in place');
  assert.equal((await q.try(`update enrollments set closed_at = now(), closed_reason = 'duplicate' where id = $1`, [ID.jordanEnrollment])).ok, false, 'or close it');
  for (const t of ['people', 'knowledge_records', 'enrollments', 'activity_events', 'audit_log']) {
    assert.equal((await q.try(`delete from ${t} where church_id = $1`, [CHURCH.riverbend])).ok, false, `nobody signed in deletes from ${t}`);
  }
}));

test('finding 1: privileges match the intended set exactly; anon has none, nothing is granted to everyone', () => as('owner', async (q) => {
  const anonT = await q(`select table_name, privilege_type from information_schema.role_table_grants where grantee in ('anon', 'PUBLIC') and table_schema = 'public'`);
  assert.deepEqual(anonT, [], 'anon and PUBLIC hold no table privileges');
  const anonF = await q(`select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'execute'))`);
  assert.deepEqual(anonF, [], 'anon can call no function');
  const del = await q(`select table_name from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')`);
  assert.deepEqual(del, [], 'signed-in people never delete, truncate or alter');
  const wide = await q(`select table_name from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and privilege_type = 'UPDATE' and table_name in ('churches', 'enrollments', 'knowledge_approvers', 'integration_connections')`);
  assert.deepEqual(wide, [], 'tables meant to be updated column by column have no table-wide UPDATE');
  const defaults = await q(`select defaclobjtype, array_to_string(defaclacl, ',') acl from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace where n.nspname = 'public'`);
  for (const d of defaults) assert.doesNotMatch(d.acl, /(^|,)(anon|authenticated)?=/, `objects created later start without privileges for anon, authenticated or everyone (${d.defaclobjtype})`);
}));

test('finding 3: a request without a signed-in user is never treated as MissionForm itself', () => as('owner', async (q) => {
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', '{}', true)`);
  assert.equal((await q(`select is_system() s`))[0].s, false);
  for (const t of ['churches', 'people', 'enrollments', 'knowledge_records']) {
    assert.equal((await q(`select count(*)::int n from ${t}`))[0].n, 0, `no user, no ${t}`);
  }
  const w = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'completed', $3)`, [CHURCH.riverbend, ID.jordanEnrollment, PERSON.jordan]);
  assert.equal(w.ok, false, 'a write with no user is refused, not waved through as an import');
  await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`);
  assert.equal((await q(`select is_system() s`))[0].s, true, 'MissionForm’s own connection is system work');
}));

test('finding 4: termination keeps the records for the retention period; erasure is MissionForm-only and leaves a record', () => as('owner', async (q) => {
  await q(`select set_config('missionform.erasing_church', $1, true)`, [CHURCH.cedar]);
  assert.match((await q.try(`delete from churches where id = $1`, [CHURCH.cedar])).error, /only a terminated church/, 'a live church can’t be erased');
  await q(`update churches set status = 'terminated' where id = $1`, [CHURCH.cedar]);
  assert.ok((await q(`select terminated_at from churches where id = $1`, [CHURCH.cedar]))[0].terminated_at, 'termination is dated');
  assert.ok((await q(`select count(*)::int n from audit_log where church_id = $1`, [CHURCH.cedar]))[0].n > 0, 'termination removes no history');
  assert.match((await q.try(`delete from churches where id = $1`, [CHURCH.cedar])).error, /records are kept until/, 'not within the retention period');
  await q(`update churches set terminated_at = now() - interval '31 days' where id = $1`, [CHURCH.cedar]);
  await sign(q, '00000000-0000-4000-8000-000000000005');   // even Cedar Hill's own admin, with the erase declared
  await q(`select set_config('missionform.erasing_church', $1, true)`, [CHURCH.cedar]);
  assert.equal((await q.try(`delete from churches where id = $1`, [CHURCH.cedar])).ok, false, 'a signed-in person can never erase');
  await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`);
  const before = (await q(`select count(*)::int n from audit_log where church_id = $1`, [CHURCH.cedar]))[0].n;
  await q(`delete from churches where id = $1`, [CHURCH.cedar]);
  const [rec] = await q(`select church_slug, audit_rows_erased from church_erasures where erased_church_id = $1`, [CHURCH.cedar]);
  assert.deepEqual(rec, { church_slug: 'cedar-hill', audit_rows_erased: before }, 'the erasure itself is recorded');
  assert.equal((await q.try(`delete from church_erasures where erased_church_id = $1`, [CHURCH.cedar])).ok, false, 'and the record is permanent');
  await sign(q, DANA);
  assert.equal((await q.try(`select count(*) from church_erasures`)).ok, false, 'only MissionForm can read it');
}));
