// 0034 (MF-D-45, MF-D-46): workflow cards follow stages, linking catches up, and a background check's full status
// is read only by the church's safeguarding lead.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, PERSON, USERS } from './helpers.js';

after(end);
const C = CHURCH.riverbend;
const SAM = '20000000-0000-4000-8000-000000000006';
const GREETER = '14000000-0000-4000-8000-000000000001';
const sign = async (q, who, aal = 'aal2') => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal })]);
};
const moves = (q) => q(`select o.kind, o.status, o.payload->>'to_step' as to_step from planning_center_outbox o join enrollments e on e.id = o.enrollment_id
  where o.church_id = $1 and e.person_id = $2 order by o.created_at`, [C, SAM]);

// A three-stage pathway on the Greeter role, a workflow with matching steps, Sam linked to Planning Center.
async function setup(q, { cards = true, link = true } = {}) {
  const [c] = await q(`update integration_connections set external_org_id = '551148', status = 'active' where church_id = $1 and provider = 'planning_center' returning id`, [C]);
  await q(`insert into integration_secrets (connection_id, token_ciphertext, key_version) values ($1, '\\x00'::bytea, 1) on conflict do nothing`, [c.id]);
  const [p] = await q(`insert into pathways (church_id, serving_role_id, name) values ($1, $2, 'Greeter (stages)') returning id`, [C, GREETER]);
  const [v] = await q(`insert into pathway_versions (church_id, pathway_id, version, status, published_at, definition) values ($1, $2, 1, 'published', now(), $3) returning id`,
    [C, p.id, JSON.stringify({ stages: [
      { key: 'belong', name: 'Belong', activities: [{ key: 'a1', kind: 'lesson', title: 'One' }] },
      { key: 'understand', name: 'Understand', activities: [{ key: 'a2', kind: 'lesson', title: 'Two' }] },
      { key: 'equip', name: 'Equip', activities: [{ key: 'a3', kind: 'lesson', title: 'Three' }] }] })]);
  await sign(q, 'dana');
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [C]);
  await q(`select apply_planning_center_snapshot($1, $2, $3, '[]')`, [C, run, JSON.stringify({ people: [{ id: 'pco-sam', first_name: 'Sam', last_name: 'PC' }], teams: [] })]);
  await q(`select apply_planning_center_workflows($1, $2, '{}')`, [C, JSON.stringify([{ id: 'wf1', name: 'First Impressions',
    steps: [{ id: 'b', name: 'Belong', sequence: 1 }, { id: 'u', name: ' understand ', sequence: 2 }, { id: 'e', name: 'Equip', sequence: 3 }, { id: 'g', name: 'Grow', sequence: 4 }] }])]);
  await q(`select relink_planning_center_person($1, 'pco-sam', $2)`, [C, SAM]);
  if (cards) await q(`select set_planning_center_write($1, 'workflow_cards', true)`, [C]);
  if (link) await q(`select link_pathway_workflow($1, $2, 'wf1', null)`, [C, p.id]);
  return { pathway: p.id, version: v.id };
}
async function enrollAndAccept(q, version) {
  await sign(q, 'ben');
  const [{ id }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`, [C, SAM, version, PERSON.maria]);
  await sign(q, 'sam', 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [C, id, SAM]);
  return id;
}
const complete = async (q, e, key) => { await sign(q, 'owner');
  await q(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, $3, 'completed', $4)`, [C, e, key, SAM]); };

test('linking maps stages to steps by name', () => as('owner', async (q) => {
  const { pathway } = await setup(q);
  await sign(q, 'dana');
  const [l] = await q(`select stage_map from planning_center_pathway_links where pathway_id = $1`, [pathway]);
  assert.deepEqual(l.stage_map, { belong: 'b', understand: 'u', equip: 'e' });
  assert.equal((await q.try(`select link_pathway_workflow($1, $2, 'wf1', '{"belong": "nope"}')`, [C, pathway])).ok, false, 'a step from elsewhere is refused');
}));

test('the card moves forward with each stage reached, once per step', () => as('owner', async (q) => {
  const { version } = await setup(q);
  const e = await enrollAndAccept(q, version);
  await complete(q, e, 'a1');                               // now on Understand
  await complete(q, e, 'a1');                               // the same stage again queues nothing new
  await complete(q, e, 'a2');                               // now on Equip
  await sign(q, 'dana');
  assert.deepEqual((await moves(q)).map((r) => [r.kind, r.to_step]), [['create_card', null], ['move_card', 'u'], ['move_card', 'e']]);
}));

test('linking a pathway catches up people who already accepted, at the stage they reached', () => as('owner', async (q) => {
  const { pathway, version } = await setup(q, { link: false });
  const e = await enrollAndAccept(q, version);
  await complete(q, e, 'a1');
  await sign(q, 'dana');
  assert.deepEqual(await moves(q), [], 'nothing before the link');
  await q(`select link_pathway_workflow($1, $2, 'wf1', null)`, [C, pathway]);
  assert.deepEqual((await moves(q)).map((r) => [r.kind, r.to_step]), [['create_card', null], ['move_card', 'u']]);
}));

test('switching cards on catches up too; invited-but-not-accepted people wait', () => as('owner', async (q) => {
  const { version } = await setup(q, { cards: false });
  await sign(q, 'ben');
  await q(`insert into enrollments (church_id, person_id, pathway_version_id) values ($1, $2, $3)`, [C, SAM, version]);
  await sign(q, 'dana');
  await q(`select set_planning_center_write($1, 'workflow_cards', true)`, [C]);
  assert.deepEqual(await moves(q), []);
  await sign(q, 'sam', 'aal1');
  const [{ id }] = await q(`select id from enrollments where person_id = $1 and pathway_version_id = $2`, [SAM, version]);
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [C, id, SAM]);
  await sign(q, 'dana');
  assert.deepEqual((await moves(q)).map((r) => r.kind), ['create_card']);
}));

// ── Background checks ──
const checks = (q, rows) => q(`select apply_planning_center_background_checks($1, $2)`, [C, JSON.stringify(rows)]);
const state = (q) => q(`select background_check_state($1, $2) as s`, [C, SAM]).then((r) => r[0].s);

test('the full status: in progress, then with the lead, then cleared; only the lead sees "not clear"', () => as('owner', async (q) => {
  await setup(q);
  await sign(q, 'dana');
  assert.equal((await q.try(`select set_safeguarding_lead($1, $2)`, [C, SAM])).ok, false, 'a volunteer can’t be the lead');
  await q(`select set_safeguarding_lead($1, $2)`, [C, PERSON.ben]);
  await checks(q, [{ person: 'pco-sam', status: 'report_processing', at: '2026-12-01T00:00:00Z' }]);
  await sign(q, 'owner');
  assert.equal(await state(q), 'in_progress');
  await sign(q, 'dana');
  await checks(q, [{ person: 'pco-sam', status: 'manual_not_clear', at: '2026-12-02T00:00:00Z' }]);
  await sign(q, 'owner');
  assert.equal(await state(q), 'in_review', 'everyone else sees it’s with the lead, never the result');

  for (const who of ['dana', 'maria', 'sam']) {
    await sign(q, who, who === 'sam' ? 'aal1' : 'aal2');
    assert.deepEqual(await q(`select * from planning_center_background_checks`), [], `${who} can’t read raw results`);
    assert.deepEqual(await q(`select * from background_checks_for_lead($1)`, [C]), [], who);
  }
  await sign(q, 'ben');
  assert.deepEqual((await q(`select status from background_checks_for_lead($1)`, [C])).map((r) => r.status), ['manual_not_clear']);

  await sign(q, 'dana');
  await checks(q, [{ person: 'pco-sam', status: 'complete_clear', at: '2026-12-03T00:00:00Z' }]);
  await sign(q, 'owner');
  assert.equal(await state(q), 'cleared');
  assert.deepEqual((await q(`select status from safeguarding_records where person_id = $1 and item = 'background_check' order by at`, [SAM])).map((r) => r.status),
    ['pending', 'complete'], 'one record per change of meaning');
}));

test('only a church admin names the lead or applies checks', () => as('owner', async (q) => {
  await setup(q);
  for (const who of ['ben', 'maria']) {
    await sign(q, who);
    assert.equal((await q.try(`select set_safeguarding_lead($1, $2)`, [C, PERSON.ben])).ok, false, who);
    assert.equal((await q.try(`select apply_planning_center_background_checks($1, '[]')`, [C])).ok, false, who);
  }
}));
