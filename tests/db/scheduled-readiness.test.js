// MF-032 (0030, MF-D-41): who is scheduled in Planning Center, and where they are with that role. States only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, PERSON, USERS } from './helpers.js';

after(end);
const C = CHURCH.riverbend;
const GREETER = '14000000-0000-4000-8000-000000000001';
const JORDAN_ENROLLMENT = '60000000-0000-4000-8000-000000000001';   // Greeter pathway, latest conversation "not yet"
const sign = async (q, who) => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal: 'aal2' })]);
};
const day = (n) => new Date(Date.now() + n * 86400_000).toISOString();

// Jordan and Marcus are both on Sunday's plan as greeters. Jordan has a Greeter journey; Marcus has none.
async function setup(q) {
  await q(`update integration_connections set external_org_id = '551148', status = 'active' where church_id = $1 and provider = 'planning_center'`, [C]);
  // The seed links Jordan to the church's earlier fictional org; that link ends, and Jordan can be linked again (0030).
  await q(`update external_ids set unlinked_at = now() where church_id = $1 and local_id = $2`, [C, PERSON.jordan]);
  await sign(q, 'dana');
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [C]);
  await q(`select apply_planning_center_snapshot($1, $2, $3, '[]')`, [C, run, JSON.stringify({
    people: [{ id: 'j1', first_name: 'Jordan', last_name: 'PC' }, { id: 'm1', first_name: 'Marcus', last_name: 'Hale' }],
    teams: [{ id: 'greet', name: 'Greeters', positions: [{ id: 'g', name: 'Greeter' }], members: [] }] })]);
  await q(`select apply_planning_center_schedule($1, $2, $3)`, [C, run, JSON.stringify({ window_start: day(0), window_end: day(56), schedule: [
    { id: 's1', plan: 'p', starts_at: day(3), title: 'Sunday', person: 'j1', team: 'greet', position: 'Greeter', status: 'confirmed' },
    { id: 's2', plan: 'p', starts_at: day(3), title: 'Sunday', person: 'm1', team: 'greet', position: 'Greeter', status: 'unconfirmed' },
    { id: 's3', plan: 'p2', starts_at: day(40), title: 'Later', person: 'm1', team: 'greet', position: 'Greeter', status: 'unconfirmed' }] })]);
  await q(`select relink_planning_center_person($1, 'j1', $2)`, [C, PERSON.jordan]);
  await q(`select map_planning_center_position($1, 'g', $2)`, [C, GREETER]);
}
const states = async (q, who = 'dana', days = 28) => {
  await sign(q, who);
  return (await q(`select person_name, role_name, schedule_status, readiness from scheduled_readiness($1, null, $2) order by person_name`, [C, days]))
    .map((r) => ({ ...r, person_name: r.person_name.replace(' (fictional)', '') }));
};

test('each scheduled person shows a plain state for that role: not yet, then ready; or no pathway', () => as('owner', async (q) => {
  await setup(q);
  const before = await states(q);
  assert.equal(before.length, 2, 'only the next 4 weeks by default');
  assert.deepEqual(before.map((r) => [r.person_name.split(' ')[0], r.readiness]), [['Jordan', 'not_yet'], ['Marcus', 'no_pathway']]);
  assert.deepEqual(before.map((r) => r.schedule_status), ['confirmed', 'unconfirmed']);

  await sign(q, 'ben');                                                       // the leader decides, after a conversation
  await q(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision) values ($1, $2, $3, 'ready')`, [C, JORDAN_ENROLLMENT, PERSON.ben]);
  assert.equal((await states(q)).find((r) => r.person_name.startsWith('Jordan')).readiness, 'ready');
  await sign(q, 'ben');
  await q(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision) values ($1, $2, $3, 'withdrawn')`, [C, JORDAN_ENROLLMENT, PERSON.ben]);
  assert.equal((await states(q)).find((r) => r.person_name.startsWith('Jordan')).readiness, 'on_pathway', 'a withdrawn "ready" no longer counts');

  assert.equal((await states(q, 'dana', 56)).length, 3, 'a wider window shows later plans');
}));

test('no score: the result has states and dates, nothing to rank', () => as('owner', async (q) => {
  await setup(q);
  await sign(q, 'dana');
  const cols = (await q(`select * from scheduled_readiness($1) limit 1`, [C]))[0];
  assert.deepEqual(Object.keys(cols).sort(), ['decided_at', 'ministry_id', 'ministry_name', 'person_id', 'person_name', 'plan_title', 'readiness',
    'role_name', 'safeguarding_open', 'schedule_status', 'serving_role_id', 'starts_at']);
  for (const r of await q(`select readiness from scheduled_readiness($1)`, [C])) assert.ok(['ready', 'not_yet', 'on_pathway', 'no_pathway'].includes(r.readiness));
}));

test('the ministry’s leader sees it; mentors, volunteers and other churches don’t', () => as('owner', async (q) => {
  await setup(q);
  assert.equal((await states(q, 'ben')).length, 2, 'Ben leads First Impressions');
  for (const who of ['maria', 'jordan', 'elena']) {
    await sign(q, who);
    const r = await q.try(`select * from scheduled_readiness($1)`, [C]);
    assert.equal(r.ok, false, who);
  }
}));
