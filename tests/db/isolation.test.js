// Church isolation: the database is the security boundary. Every tenant table is checked, and a new table
// without row-level security or without church_id fails the first test until it is added here deliberately.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);

// Tables with church_id. Anything else in public must be listed in GLOBAL with a reason.
const TENANT = ['pathway_includes', 'church_logos', 'shadow_plans', 'journey_notes', 'safeguarding_records', 'procedure_updates', 'update_acknowledgments', 'enrollment_responses', 'reflections', 'enrollment_moves', 'template_adoptions', 'knowledge_approvers', 'campuses', 'ministries', 'teams', 'serving_roles', 'people', 'church_memberships', 'audit_log',
  'knowledge_records', 'knowledge_revisions', 'pathways', 'pathway_versions', 'enrollments', 'activity_events',
  'readiness_confirmations', 'integration_connections', 'external_ids', 'sync_runs',
  'planning_center_people', 'planning_center_teams', 'servings', 'pathway_queue_decisions', 'planning_center_positions',
  'planning_center_schedule', 'planning_center_campuses', 'planning_center_write_switches', 'planning_center_workflows',
  'planning_center_pathway_links', 'planning_center_outbox', 'planning_center_cards', 'planning_center_shadow_entries',
  'church_links', 'background_check_submissions', 'safeguarding_leads', 'planning_center_background_checks'];
const GLOBAL = {
  church_erasures: 'a record that a terminated church was erased (0024): no personal data, no tenant rows, readable only by MissionForm itself',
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
  const del = await q.try(`delete from ministries where id = $1`, [ID.cedarWorship]);
  assert.ok(!del.ok || del.count === 0, 'delete must be refused');  // since 0010 nobody may delete ministries at all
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

// Writes, table by table: take a real Cedar Hill row, then as Riverbend's admin try to copy it (with a fresh id),
// change it and delete it. Every attempt must fail or touch nothing. Riverbend's admin is the most privileged
// signed-in person in Riverbend, so if this holds for them it holds for everyone there.
const KEY = { external_ids: ['external_org_id', 'external_type', 'external_id'],
  planning_center_people: ['external_org_id', 'external_id'], planning_center_teams: ['external_org_id', 'external_id'],
  planning_center_positions: ['external_org_id', 'external_id'], planning_center_schedule: ['external_org_id', 'external_id'],
  planning_center_campuses: ['external_org_id', 'external_id'], planning_center_workflows: ['external_org_id', 'external_id'],
  planning_center_pathway_links: ['pathway_id'], planning_center_cards: ['enrollment_id'], planning_center_shadow_entries: ['shadow_plan_id'],
  planning_center_background_checks: ['external_org_id', 'person_external_id'] };
test('a church admin cannot insert, update or delete another church’s rows in any tenant table', async () => {
  const samples = {};
  await as('owner', async (q) => {
    for (const t of TENANT) {
      const [row] = await q(`select to_jsonb(x) as r from ${t} x where church_id = $1 limit 1`, [CHURCH.cedar]);
      assert.ok(row, `seed has no Cedar Hill row in ${t}`);
      samples[t] = row.r;
    }
  });
  await as('dana', async (q) => {
    for (const t of TENANT) {
      const copy = { ...samples[t] };
      if ('id' in copy) copy.id = t === 'audit_log' ? null : crypto.randomUUID();
      if (t === 'external_ids') copy.external_id = 'copied';
      // A copied revision must get past the workflow rule (new revisions start as drafts) so row-level security decides.
      if (t === 'knowledge_revisions') Object.assign(copy, { status: 'draft', approved_by: null, approved_at: null, submitted_by: null, submitted_at: null, rejected_by: null, rejected_at: null });
      // A copied move must pass the move rules (from the version the person is on now) so row-level security decides.
      if (t === 'enrollment_moves') copy.from_version_id = copy.to_version_id;
      const ins = await q.try(`insert into ${t} select * from jsonb_populate_record(null::${t}, $1)`, [copy]);
      assert.equal(ins.ok, false, `${t}: cross-church insert succeeded`);
      assert.equal(ins.code, '42501', `${t}: insert failed for the wrong reason: ${ins.error}`);

      const where = KEY[t] ? KEY[t].map((k, i) => `${k} = $${i + 2}`).join(' and ') : 'id = $2';
      const params = KEY[t] ? [CHURCH.cedar, ...KEY[t].map((k) => samples[t][k])] : [CHURCH.cedar, samples[t].id];
      const upd = await q.try(`update ${t} set church_id = church_id where church_id = $1 and ${where}`, params);
      assert.ok(!upd.ok || upd.count === 0, `${t}: cross-church update touched ${upd.count} rows`);
      const del = await q.try(`delete from ${t} where church_id = $1 and ${where}`, params);
      assert.ok(!del.ok || del.count === 0, `${t}: cross-church delete removed ${del.count} rows`);
    }
  });
  await as('owner', async (q) => {
    for (const t of TENANT) {
      const [{ n }] = await q(`select count(*)::int as n from ${t} where church_id = $1`, [CHURCH.cedar]);
      assert.ok(n >= 1, `${t}: Cedar Hill rows disappeared`);
    }
  });
});

test('a church admin cannot move a row of their own church into another church', () => as('dana', async (q) => {
  for (const t of ['ministries', 'people', 'knowledge_records', 'pathways', 'enrollments']) {
    const r = await q.try(`update ${t} set church_id = $1 where church_id = $2`, [CHURCH.cedar, CHURCH.riverbend]);
    assert.ok(!r.ok, `${t}: a row was moved into another church`);
  }
}));
