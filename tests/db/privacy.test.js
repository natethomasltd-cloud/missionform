// Within-church privacy (OVERWATCH review 001): inside one church, people see only the journeys that are theirs to see.
// A ministry leader sees journeys in their ministry; a mentor sees the journeys they mentor; a volunteer sees their own.
// Everything tied to a journey (progress, reflections, notes, answers, shadow plans) follows the journey.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, PERSON } from './helpers.js';

after(end);
const U = { dana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002', maria: '00000000-0000-4000-8000-000000000003', jordan: '00000000-0000-4000-8000-000000000004', sam: '00000000-0000-4000-8000-000000000006' };
const NEXT_GEN = '12000000-0000-4000-8000-000000000002', SAM = '20000000-0000-4000-8000-000000000006';
const sign = async (q, sub, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, aal })]); };
const owner = async (q) => { await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`); };

// Jordan is already on First Impressions (seed, led by Ben). Give him a Next Gen journey Ben has nothing to do with,
// and give Sam a First Impressions journey mentored by Maria.
async function setUp(q) {
  await owner(q);
  const [{ team }] = await q(`insert into teams (church_id, ministry_id, name) values ($1, $2, 'Nursery') returning id as team`, [CHURCH.riverbend, NEXT_GEN]);
  const [{ role }] = await q(`insert into serving_roles (church_id, team_id, name) values ($1, $2, 'Nursery helper') returning id as role`, [CHURCH.riverbend, team]);
  const [{ pw }] = await q(`insert into pathways (church_id, serving_role_id, name) values ($1, $2, 'Nursery helper') returning id as pw`, [CHURCH.riverbend, role]);
  const [{ v }] = await q(`insert into pathway_versions (church_id, pathway_id, version, definition, status, published_at) values ($1, $2, 1, '{"stages":[{"key":"equip","name":"Equip","activities":[{"key":"ratios","kind":"lesson","title":"Ratios"}]}]}', 'published', now()) returning id as v`, [CHURCH.riverbend, pw]);
  const [{ ng }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id) values ($1, $2, $3) returning id as ng`, [CHURCH.riverbend, PERSON.jordan, v]);
  await q(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by) values ($1, $2, 'ratios', 'Next Gen reflection', $3)`, [CHURCH.riverbend, ng, PERSON.jordan]);
  const [{ sam }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, '51000000-0000-4000-8000-000000000001', $3) returning id as sam`, [CHURCH.riverbend, SAM, PERSON.maria]);
  return { ng, sam };
}
const sees = async (q, table, where, params) => (await q(`select count(*)::int n from ${table} where ${where}`, params))[0].n > 0;

test('a ministry leader sees journeys in their ministry, not the same person’s journeys elsewhere', () => as('owner', async (q) => {
  const { ng } = await setUp(q);
  await sign(q, U.ben);
  assert.equal(await sees(q, 'enrollments', 'id = $1', ['60000000-0000-4000-8000-000000000001']), true, 'Ben sees Jordan’s First Impressions journey');
  assert.equal(await sees(q, 'enrollments', 'id = $1', [ng]), false, 'Ben does not see Jordan’s Next Gen journey');
  assert.equal(await sees(q, 'reflections', 'enrollment_id = $1', [ng]), false, 'nor what Jordan wrote there');
}));

test('a mentor sees the journeys they mentor, and nobody else’s', () => as('owner', async (q) => {
  const { ng, sam } = await setUp(q);
  await sign(q, U.maria, 'aal1');
  assert.equal(await sees(q, 'enrollments', 'id = $1', [sam]), true, 'Maria sees Sam, whom she mentors');
  assert.equal(await sees(q, 'enrollments', 'id = $1', [ng]), false, 'Maria does not see Jordan’s Next Gen journey');
}));

test('a volunteer sees only their own journeys, and their shared foundations stay visible to those who lead them', () => as('owner', async (q) => {
  const { ng, sam } = await setUp(q);
  await sign(q, U.sam, 'aal1');
  assert.equal(await sees(q, 'enrollments', 'id = $1', [sam]), true);
  assert.equal(await sees(q, 'enrollments', 'id = $1 or id = $2', [ng, '60000000-0000-4000-8000-000000000001']), false, 'Sam sees nothing of Jordan');
  assert.equal(await sees(q, 'reflections', 'enrollment_id = $1', [ng]), false);
  await sign(q, U.jordan, 'aal1');
  assert.equal(await sees(q, 'enrollments', 'id = $1', [ng]), true, 'Jordan sees his own Next Gen journey');
  await sign(q, U.dana);
  assert.equal(await sees(q, 'enrollments', 'id = $1', [ng]), true, 'the church admin sees every journey');
}));

test('a church-wide ministry leader sees every journey; a ministry leader still sees only theirs', () => as('owner', async (q) => {
  const { ng } = await setUp(q);
  await owner(q);
  await q(`insert into church_memberships (church_id, person_id, role, ministry_id) values ($1, $2, 'ministry_leader', null)`, [CHURCH.riverbend, PERSON.maria]);
  await sign(q, U.maria, 'aal1');
  assert.equal(await sees(q, 'enrollments', 'id = $1', [ng]), true, 'Maria, now leading across all ministries, sees Jordan’s Next Gen journey');
  assert.equal(await sees(q, 'reflections', 'enrollment_id = $1', [ng]), true);
  await sign(q, U.ben);
  assert.equal(await sees(q, 'enrollments', 'id = $1', [ng]), false, 'Ben, First Impressions only, still does not');
}));
