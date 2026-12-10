// MF-050 (0031; MF-D-36, MF-D-42): Planning Center writes start as outbox rows, written in the same transaction as
// the MissionForm change, only when the church switched that kind of write on. Working the outbox is for leaders,
// mentors and admins; the result is recorded, and anything unexpected waits for an admin.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON, USERS } from './helpers.js';

after(end);
const C = CHURCH.riverbend;
const SAM = '20000000-0000-4000-8000-000000000006';
const GREETER = '14000000-0000-4000-8000-000000000001';
const GREETER_PATHWAY = '50000000-0000-4000-8000-000000000001';
const sign = async (q, who, aal = 'aal2') => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal })]);
};
// Sam's rows only: switching cards on also catches up seed volunteers who already accepted.
const outbox = (q) => q(`select o.kind, o.status, o.payload, o.detail from planning_center_outbox o join enrollments e on e.id = o.enrollment_id
  where o.church_id = $1 and e.person_id = $2 order by o.created_at`, [C, SAM]);

// Riverbend connected to the dev org; Sam linked to a Planning Center person; Greeters mapped with a shadow position.
async function setup(q, { cards = true, shadows = true, linkSam = true } = {}) {
  const [c] = await q(`update integration_connections set external_org_id = '551148', status = 'active' where church_id = $1 and provider = 'planning_center' returning id`, [C]);
  await q(`insert into integration_secrets (connection_id, token_ciphertext, key_version) values ($1, '\\x00'::bytea, 1) on conflict do nothing`, [c.id]);
  await sign(q, 'dana');
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [C]);
  await q(`select apply_planning_center_snapshot($1, $2, $3, '[]')`, [C, run, JSON.stringify({
    people: [{ id: 'pco-sam', first_name: 'Sam', last_name: 'PC' }],
    teams: [{ id: 'greet', name: 'Greeters', positions: [{ id: 'g', name: 'Greeter' }, { id: 'gs', name: 'Greeter (shadow)' }], members: [] }] })]);
  await q(`select apply_planning_center_workflows($1, $2, $3)`, [C, JSON.stringify([{ id: 'wf1', name: 'New greeters',
    steps: [{ id: 'st1', name: 'Belong', sequence: 1 }, { id: 'st2', name: 'Understand', sequence: 2 }, { id: 'st3', name: 'Equip', sequence: 3 }] }]), JSON.stringify({ greet: 'svc1' })]);
  await q(`select map_planning_center_position($1, 'g', $2)`, [C, GREETER]);
  await q(`select map_planning_center_position($1, 'gs', null)`, [C]);
  await q(`select set_planning_center_shadow_position($1, 'greet', 'Greeter (shadow)')`, [C]);
  await q(`select link_pathway_workflow($1, $2, 'wf1', null)`, [C, GREETER_PATHWAY]);   // stages matched to steps by name
  if (linkSam) await q(`select relink_planning_center_person($1, 'pco-sam', $2)`, [C, SAM]);
  if (cards) await q(`select set_planning_center_write($1, 'workflow_cards', true)`, [C]);
  if (shadows) await q(`select set_planning_center_write($1, 'shadow_schedule', true)`, [C]);
}
async function enrollSam(q, { accept = true } = {}) {
  await sign(q, 'ben');
  const [{ id }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`,
    [C, SAM, ID.greeterV1, PERSON.maria]);
  if (!accept) return id;
  await sign(q, 'sam', 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [C, id, SAM]);
  return id;
}
const nextSunday = async (q, weeks = 1) => (await q(`select (current_date + (7 - extract(isodow from current_date))::int + 7 * $1)::text as d`, [weeks]))[0].d;

test('nothing is queued until the church switches writes on', () => as('owner', async (q) => {
  await setup(q, { cards: false, shadows: false });
  await enrollSam(q);
  await sign(q, 'dana');
  assert.deepEqual(await outbox(q), []);
}));

test('an invitation queues nothing; accepting it queues one card; more steps on the first stage queue nothing more', () => as('owner', async (q) => {
  await setup(q, { shadows: false });
  const e = await enrollSam(q, { accept: false });
  await sign(q, 'dana');
  assert.deepEqual(await outbox(q), [], 'the card waits for the person’s yes');
  await sign(q, 'sam', 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [C, e, SAM]);
  await q(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'completed', $3)`, [C, e, SAM]);
  await sign(q, 'dana');
  const rows = await outbox(q);
  assert.deepEqual(rows.map((r) => [r.kind, r.status, r.payload.person, r.payload.workflow]), [['create_card', 'pending', 'pco-sam', 'wf1']],
    'the Greeter pathway has only Belong, the first step, where a new card already starts');
}));

test('a person not linked to Planning Center waits for an admin, who links them and retries', () => as('owner', async (q) => {
  await setup(q, { shadows: false, linkSam: false });
  await enrollSam(q);
  await sign(q, 'dana');
  let [row] = await outbox(q);
  assert.equal(row.status, 'needs_admin'); assert.match(row.detail, /isn’t linked/);
  const [o] = await q(`select o.id from planning_center_outbox o join enrollments e on e.id = o.enrollment_id where o.church_id = $1 and e.person_id = $2`, [C, SAM]);
  assert.equal((await q.try(`select planning_center_outbox_decide($1, $2, true)`, [C, o.id])).ok, false, 'retrying before the cause is fixed says why');
  await q(`select relink_planning_center_person($1, 'pco-sam', $2)`, [C, SAM]);
  await q(`select planning_center_outbox_decide($1, $2, true)`, [C, o.id]);
  [row] = await outbox(q);
  assert.deepEqual([row.status, row.payload.person], ['pending', 'pco-sam']);
}));

test('a confirmed shadow Sunday queues a plan entry in the shadow position; changing the Sunday declines it', () => as('owner', async (q) => {
  await setup(q, { cards: false });
  const e = await enrollSam(q);
  const s1 = await nextSunday(q, 1); const s2 = await nextSunday(q, 2);
  const plan = async (who, person, status, sunday) => { await sign(q, who, 'aal1');
    await q(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person) values ($1, $2, $3, $4, $5)`, [C, e, sunday, status, person]); };
  await plan('sam', SAM, 'requested', s1);
  await plan('maria', PERSON.maria, 'confirmed', s1);
  await sign(q, 'dana');
  let rows = await outbox(q);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].kind, rows[0].payload.position, rows[0].payload.team, rows[0].payload.service_type, rows[0].payload.sunday, rows[0].payload.note],
    ['schedule_shadow', 'Greeter (shadow)', 'greet', 'svc1', s1, 'Shadowing with Maria']);

  await plan('sam', SAM, 'requested', s2);                 // Sam asks for another Sunday
  await sign(q, 'dana');
  rows = await outbox(q);
  assert.deepEqual(rows.map((r) => r.kind), ['schedule_shadow', 'decline_shadow'], 'the first Sunday is declined, never deleted');
}));

test('working the outbox: claimed once, results recorded; volunteers and other churches can’t', () => as('owner', async (q) => {
  await setup(q, { shadows: false });
  const e = await enrollSam(q);
  for (const who of ['sam', 'jordan', 'elena']) {
    await sign(q, who);
    assert.equal((await q.try(`select * from pco_outbox_claim($1)`, [C])).ok, false, who);
  }
  await sign(q, 'maria');                                   // a mentor's request can carry writes out
  const claimed = await q(`select id, kind, token_ciphertext is not null as sealed from pco_outbox_claim($1)`, [C]);
  assert.deepEqual(claimed.map((r) => [r.kind, r.sealed]), [['create_card', true]]);
  assert.equal((await q(`select count(*)::int n from pco_outbox_claim($1)`, [C]))[0].n, 0, 'a claimed item isn’t handed out twice');
  await q(`select pco_outbox_finish($1, $2, 'done', 'Card created', '{"card": "card9", "step": "st1"}')`, [C, claimed[0].id]);
  await sign(q, 'dana');
  assert.deepEqual(await q(`select card_external_id, current_step from planning_center_cards where enrollment_id = $1`, [e]), [{ card_external_id: 'card9', current_step: 'st1' }]);
  assert.equal((await q.try(`update planning_center_outbox set status = 'done'`)).ok, false, 'nobody edits the outbox directly');
  assert.equal((await q.try(`delete from planning_center_outbox`)).ok, false);
}));

test('only a church admin switches writes on, links workflows or sets shadow positions', () => as('owner', async (q) => {
  await setup(q, { cards: false, shadows: false });
  for (const who of ['ben', 'maria', 'elena']) {
    await sign(q, who);
    for (const sql of [`select set_planning_center_write($1, 'workflow_cards', true)`, `select link_pathway_workflow($1, '${GREETER_PATHWAY}', null, '{}')`,
      `select set_planning_center_shadow_position($1, 'greet', 'x')`]) {
      assert.equal((await q.try(sql, [C])).ok, false, `${who}: ${sql}`);
    }
  }
}));
