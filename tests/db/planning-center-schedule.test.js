// MF-021 schedules and campuses (0029, MF-D-40): the upcoming window from Planning Center, in MissionForm terms.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, USERS } from './helpers.js';

after(end);
const C = CHURCH.riverbend;
const sign = async (q, who) => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal: 'aal2' })]);
};
const day = (n) => new Date(Date.now() + n * 86400_000).toISOString();
const PEOPLE = { people: [{ id: 'p1', first_name: 'Marcus', last_name: 'Hale' }, { id: 'p2', first_name: 'Sam', last_name: 'Okafor' }],
  teams: [{ id: 'prod', name: 'Production', positions: [{ id: 'producer', name: 'Producer' }, { id: 'lights', name: 'Lights' }],
            members: [{ person: 'p1', position: 'producer' }, { person: 'p2', position: 'lights' }] }] };
const entry = (id, person, position, status, inDays = 3) => ({ id, plan: 'plan1', starts_at: day(inDays), title: 'Sunday', service_type: 'Sunday',
  person, team: 'prod', position, status });

async function setup(q) {
  await q(`update integration_connections set external_org_id = '551148', status = 'active' where church_id = $1 and provider = 'planning_center'`, [C]);
  await sign(q, 'dana');
}
async function sync(q, schedule, campuses = []) {
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [C]);
  await q(`select apply_planning_center_snapshot($1, $2, $3, '[]')`, [C, run, JSON.stringify(PEOPLE)]);
  const [{ s }] = await q(`select apply_planning_center_schedule($1, $2, $3) as s`, [C, run,
    JSON.stringify({ window_start: day(0), window_end: day(56), campuses, schedule })]);
  return s;
}

test('upcoming schedule comes through as person, role and status', () => as('owner', async (q) => {
  await setup(q);
  await sync(q, [entry('e1', 'p1', 'Producer', 'unconfirmed'), entry('e2', 'p2', 'Lights', 'confirmed')]);
  await q(`select set_planning_center_team($1, 'prod', null, $2, 'Production')`, [C, ID.riverbendFI]);
  const rows = await q(`select person_name, role_name, position_name, status from planning_center_upcoming($1) order by person_name desc`, [C]);
  assert.deepEqual(rows, [{ person_name: 'Sam Okafor', role_name: 'Lights', position_name: 'Lights', status: 'confirmed' },
    { person_name: 'Marcus Hale', role_name: 'Producer', position_name: 'Producer', status: 'unconfirmed' }]);
}));

test('an entry Planning Center drops is marked removed, not deleted; a status change updates it', () => as('owner', async (q) => {
  await setup(q);
  await sync(q, [entry('e1', 'p1', 'Producer', 'unconfirmed'), entry('e2', 'p2', 'Lights', 'confirmed')]);
  const s = await sync(q, [entry('e1', 'p1', 'Producer', 'declined')]);
  assert.equal(s.removed, 1);
  const rows = await q(`select external_id, status, removed_at is not null as removed from planning_center_schedule where church_id = $1 order by 1`, [C]);
  assert.deepEqual(rows, [{ external_id: 'e1', status: 'declined', removed: false }, { external_id: 'e2', status: 'confirmed', removed: true }]);
  // Entries outside the window asked about are left alone.
  await sync(q, [entry('e3', 'p2', 'Lights', 'confirmed', 70)]);
  assert.equal((await q(`select removed_at is null as kept from planning_center_schedule where external_id = 'e3'`))[0].kept, true);
}));

test('campuses map to MissionForm campuses or are left out', () => as('owner', async (q) => {
  await setup(q);
  await sync(q, [], [{ id: 'c1', name: 'North' }]);
  const [campus] = await q(`select id from campuses where church_id = $1 and archived_at is null limit 1`, [C]);
  await q(`select map_planning_center_campus($1, 'c1', $2)`, [C, campus.id]);
  assert.equal((await q(`select campus_id from planning_center_campuses where external_id = 'c1'`))[0].campus_id, campus.id);
  await q(`select map_planning_center_campus($1, 'c1', null)`, [C]);
  assert.equal((await q(`select left_out_at is not null as out from planning_center_campuses where external_id = 'c1'`))[0].out, true);
}));

test('only a church admin syncs schedules, maps campuses or reads the upcoming list', () => as('owner', async (q) => {
  await setup(q);
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [C]);
  await q(`select apply_planning_center_snapshot($1, $2, $3, '[]')`, [C, run, JSON.stringify(PEOPLE)]);
  for (const who of ['ben', 'jordan', 'elena']) {
    await sign(q, who);
    for (const [sql, args] of [[`select apply_planning_center_schedule($1, $2, '{}')`, [C, run]], [`select map_planning_center_campus($1, 'c1', null)`, [C]],
      [`select * from planning_center_upcoming($1)`, [C]]]) {
      const r = await q.try(sql, args);
      assert.equal(r.ok, false, `${who}: ${sql}`);
    }
    assert.equal((await q(`select count(*)::int n from planning_center_schedule where church_id = $1`, [C]))[0].n, 0);
  }
}));
