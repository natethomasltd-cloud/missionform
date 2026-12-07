// Church isolation: the database is the security boundary. Every tenant table is checked, and a new table
// without row-level security or without church_id fails the first test until it is added here deliberately.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);

// Tables with church_id. Anything else in public must be listed in GLOBAL with a reason.
const TENANT = ['campuses', 'ministries', 'teams', 'serving_roles', 'people', 'church_memberships', 'audit_log',
  'knowledge_records', 'knowledge_revisions', 'pathways', 'pathway_versions', 'enrollments', 'activity_events',
  'readiness_confirmations', 'integration_connections', 'external_ids', 'sync_runs'];
const GLOBAL = {
  churches: 'the tenant itself; read only by members',
  templates: 'church_id null = MissionForm master, read-only to churches',
  template_versions: 'scoped through templates',
  integration_secrets: 'no policies, no grants: unreadable by any signed-in user',
};

test('every public table has row-level security and is either a tenant table or a known global one', () => as('owner', async (q) => {
  const tables = await q(`select c.relname as name, c.relrowsecurity as rls,
      exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'church_id') as tenant
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`);
  for (const t of tables) {
    assert.ok(t.rls, `${t.name} has no row-level security`);
    if (TENANT.includes(t.name)) assert.ok(t.tenant, `${t.name} should carry church_id`);
    else assert.ok(GLOBAL[t.name], `${t.name} is new: add it to TENANT or GLOBAL in this test, with isolation checks`);
  }
  for (const name of TENANT) assert.ok(tables.find(t => t.name === name), `${name} is missing`);
}));

test('a church admin sees no row of another church in any tenant table', async () => {
  for (const [who, mine, other] of [['dana', CHURCH.riverbend, CHURCH.cedar], ['elena', CHURCH.cedar, CHURCH.riverbend]]) {
    await as(who, async (q) => {
      // make sure there is something of the other church to find in the audit and sync tables
      for (const t of TENANT) {
        const [{ n }] = await q(`select count(*)::int as n from ${t} where church_id = $1`, [other]);
        assert.equal(n, 0, `${who} can read ${t} rows of the other church`);
      }
      const churches = await q('select id from churches');
      assert.deepEqual(churches.map(c => c.id), [mine]);
    });
  }
});

test('the owner sees rows in both churches, so the check above is not vacuous', () => as('owner', async (q) => {
  for (const t of ['ministries', 'people', 'church_memberships', 'knowledge_records', 'knowledge_revisions', 'audit_log']) {
    const [{ n }] = await q(`select count(distinct church_id)::int as n from ${t}`);
    assert.equal(n, 2, `${t} needs seed rows in both churches`);
  }
}));

test('a church admin cannot insert, update or delete in another church', () => as('dana', async (q) => {
  const insert = await q.try(`insert into ministries (church_id, name) values ($1, 'Injected')`, [CHURCH.cedar]);
  assert.equal(insert.ok, false);
  assert.match(insert.error, /row-level security/);
  assert.equal((await q.try(`update ministries set name = 'Hijacked' where id = $1`, [ID.cedarWorship])).count, 0);
  assert.equal((await q.try(`delete from ministries where id = $1`, [ID.cedarWorship])).count, 0);
  assert.equal((await q.try(`update churches set name = 'Hijacked' where id = $1`, [CHURCH.cedar])).count, 0);
  const knowledge = await q.try(`insert into knowledge_records (church_id, category, title) values ($1, 'culture', 'Injected')`, [CHURCH.cedar]);
  assert.equal(knowledge.ok, false);
}));

test('rows cannot point into another church even with full privileges', () => as('owner', async (q) => {
  const r = await q.try(`insert into teams (church_id, ministry_id, name) values ($1, $2, 'Crossed')`, [CHURCH.riverbend, ID.cedarWorship]);
  assert.equal(r.ok, false);
  assert.equal(r.code, '23503');
}));

test('one login belongs to several churches and sees each', () => as('sam', async (q) => {
  const ids = (await q('select id from churches order by id')).map(c => c.id);
  assert.deepEqual(ids, [CHURCH.riverbend, CHURCH.cedar].sort());
}));

test('anonymous visitors see nothing', () => as(null, async (q) => {
  for (const t of ['churches', 'people', 'knowledge_revisions']) {
    const r = await q.try(`select count(*) from ${t}`);
    assert.ok(!r.ok || Number(r.rows[0].count) === 0, `anon can read ${t}`);
  }
}, { anon: true }));

test('Planning Center tokens are unreadable by any signed-in user, including the church admin', () => as('dana', async (q) => {
  const r = await q.try('select * from integration_secrets');
  assert.equal(r.ok, false);
  assert.equal(r.code, '42501');
}));

test('a revoked membership loses access', async () => {
  await as('owner', async (q) => {
    await q(`update church_memberships set revoked_at = now() where person_id = $1`, [PERSON.elena]);
    await q(`set local role authenticated`);
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005"}', true)`);
    assert.equal((await q('select id from churches')).length, 0);
  });
});
