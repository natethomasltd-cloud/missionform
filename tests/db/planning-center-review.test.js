// MF-021 review (0027, MF-D-38): every import choice can be changed later. Positions map one by one, teams can be
// relinked, unlinked, left out and brought back, and a person can be pointed elsewhere, which merges away a
// duplicate the import created, never one with a sign-in, roles or journeys.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON, USERS } from './helpers.js';

after(end);
const C = CHURCH.riverbend;
const sign = async (q, who) => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal: 'aal2' })]);
};

// Riverbend's Production ministry, as MissionForm splits it: an Audio team and a Lighting team, one role each.
async function setup(q) {
  const [c] = await q(`update integration_connections set external_org_id = '551148', status = 'active' where church_id = $1 and provider = 'planning_center' returning id`, [C]);
  await q(`insert into integration_secrets (connection_id, token_ciphertext, key_version) values ($1, '\\x00'::bytea, 1) on conflict do nothing`, [c.id]);
  const roles = {};
  for (const team of ['Audio', 'Lighting']) {
    const [t] = await q(`insert into teams (church_id, ministry_id, name) values ($1, $2, $3) returning id`, [C, ID.riverbendFI, team]);
    const [r] = await q(`insert into serving_roles (church_id, team_id, name) values ($1, $2, $3) returning id`, [C, t.id, `${team} tech`]);
    roles[team] = r.id;
  }
  await q(`insert into people (church_id, display_name) values ($1, 'Dan Reyes')`, [C]);   // someone MissionForm already has
  await sign(q, 'dana');
  return roles;
}
const SNAP = {
  people: [{ id: 'p1', first_name: 'Marcus', last_name: 'Hale' }, { id: 'p2', first_name: 'Sam', last_name: 'Okafor' },
           { id: 'p3', first_name: 'Daniel', last_name: 'Reyes' }],
  teams: [{ id: 'prod', name: 'Production', positions: [{ id: 'producer', name: 'Producer' }, { id: 'lights', name: 'Lights' }],
            members: [{ person: 'p1', position: 'producer' }, { person: 'p2', position: 'lights' }, { person: 'p3', position: 'lights' }] }],
};
async function sync(q) {
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [C]);
  return (await q(`select apply_planning_center_snapshot($1, $2, $3, '[]') as c`, [C, run, JSON.stringify(SNAP)]))[0].c;
}
const serving = (q) => q(`select p.display_name as who, r.name as role from servings s join people p on p.id = s.person_id
  join serving_roles r on r.id = s.serving_role_id where s.church_id = $1 and s.ended_at is null order by 1, 2`, [C]);

test('positions map one by one to roles on different MissionForm teams, and can be moved later', () => as('owner', async (q) => {
  const roles = await setup(q);
  let c = await sync(q);
  assert.equal(c.teams_waiting, 1, 'nothing mapped yet');
  await q(`select map_planning_center_position($1, 'producer', $2)`, [C, roles.Audio]);
  await q(`select map_planning_center_position($1, 'lights', $2)`, [C, roles.Lighting]);
  assert.deepEqual(await serving(q), [{ who: 'Daniel Reyes', role: 'Lighting tech' }, { who: 'Marcus Hale', role: 'Audio tech' }, { who: 'Sam Okafor', role: 'Lighting tech' }]);
  c = await sync(q);
  assert.equal(c.teams_waiting, 0, 'every position mapped: the team no longer waits');

  // Move Producer to Lighting: Marcus's Audio serving ends (kept as history), a Lighting one opens.
  await q(`select map_planning_center_position($1, 'producer', $2)`, [C, roles.Lighting]);
  assert.deepEqual((await serving(q)).filter((s) => s.who === 'Marcus Hale'), [{ who: 'Marcus Hale', role: 'Lighting tech' }]);
  assert.equal((await q(`select count(*)::int n from servings s join people p on p.id = s.person_id where p.display_name = 'Marcus Hale' and s.ended_at is not null`))[0].n, 1);

  // Leave Lights out: Sam and Daniel stop serving there; Marcus (Producer → Lighting) stays.
  await q(`select map_planning_center_position($1, 'lights', null)`, [C]);
  assert.deepEqual(await serving(q), [{ who: 'Marcus Hale', role: 'Lighting tech' }]);
}));

test('a team default fills only unmapped positions; it can be changed, removed, left out and brought back', () => as('owner', async (q) => {
  const roles = await setup(q);
  await sync(q);
  await q(`select map_planning_center_position($1, 'lights', $2)`, [C, roles.Lighting]);
  const [{ r }] = await q(`select set_planning_center_team($1, 'prod', null, $2, 'Production') as r`, [C, ID.riverbendFI]);
  const created = r.team;
  assert.deepEqual(await serving(q), [{ who: 'Daniel Reyes', role: 'Lighting tech' }, { who: 'Marcus Hale', role: 'Producer' }, { who: 'Sam Okafor', role: 'Lighting tech' }],
    'Producer was unmapped, so it became a role on the new default team; Lights kept its own mapping');

  await q(`select set_planning_center_team($1, 'prod', null, null, null)`, [C]);
  assert.equal((await q(`select team_id from planning_center_teams where external_id = 'prod'`))[0].team_id, null, 'the default can be removed');
  assert.equal((await serving(q)).length, 3, 'removing the default keeps the mappings it made');

  await q(`select leave_out_planning_center_team($1, 'prod', true)`, [C]);
  assert.deepEqual(await serving(q), [], 'leaving the team out ends its servings');
  await q(`select leave_out_planning_center_team($1, 'prod', false)`, [C]);
  assert.equal((await serving(q)).length, 3, 'bringing it back reopens them');
  assert.ok(created);
}));

test('pointing a person elsewhere merges away a duplicate the import made, never someone with roles', () => as('owner', async (q) => {
  const roles = await setup(q);
  await sync(q);
  await q(`select map_planning_center_position($1, 'lights', $2)`, [C, roles.Lighting]);
  const [daniel] = await q(`select person_id from planning_center_people where external_id = 'p3'`);
  const [dan] = await q(`select id from people where display_name = 'Dan Reyes' and church_id = $1`, [C]);

  const [{ m }] = await q(`select relink_planning_center_person($1, 'p3', $2) as m`, [C, dan.id]);
  assert.equal(m.merged, true);
  assert.equal((await q(`select archived_at is not null as a from people where id = $1`, [daniel.person_id]))[0].a, true, 'the duplicate is archived, not deleted');
  assert.ok((await serving(q)).some((s) => s.who === 'Dan Reyes' && s.role === 'Lighting tech'), 'Dan now serves where Daniel did');
  assert.equal((await sync(q)).people_added, 0, 'the next sync doesn’t bring the duplicate back');

  // Someone with a role is never archived by a relink: they're just unlinked.
  await sign(q, 'owner');
  const [marcus] = await q(`select person_id from planning_center_people where external_id = 'p1'`);
  await q(`insert into church_memberships (church_id, person_id, role) values ($1, $2, 'volunteer')`, [C, marcus.person_id]);
  await sign(q, 'dana');
  await q(`select relink_planning_center_person($1, 'p1', null)`, [C]);
  assert.equal((await q(`select archived_at is null as kept from people where id = $1`, [marcus.person_id]))[0].kept, true);

  // A person can't be linked twice.
  assert.equal((await q.try(`select relink_planning_center_person($1, 'p2', $2)`, [C, dan.id])).ok, false);
}));

test('leaving a person out keeps them out of later syncs', () => as('owner', async (q) => {
  await setup(q);
  await sync(q);
  await q(`select leave_out_planning_center_person($1, 'p2')`, [C]);
  assert.equal((await sync(q)).people_added, 0);
  assert.equal((await q(`select count(*)::int n from people where display_name = 'Sam Okafor' and archived_at is null and church_id = $1`, [C]))[0].n, 0);
  await q(`select relink_planning_center_person($1, 'p2', null)`, [C]);
  assert.equal((await q(`select count(*)::int n from people where display_name = 'Sam Okafor' and archived_at is null and church_id = $1`, [C]))[0].n, 1, 'and in again on request');
}));

test('only a church admin changes import choices', () => as('owner', async (q) => {
  const roles = await setup(q);
  await sync(q);
  for (const who of ['ben', 'jordan', 'elena']) {
    await sign(q, who);
    for (const [sql, args] of [[`select map_planning_center_position($1, 'producer', $2)`, [C, roles.Audio]],
      [`select set_planning_center_team($1, 'prod', null, null, null)`, [C]], [`select leave_out_planning_center_team($1, 'prod', true)`, [C]],
      [`select relink_planning_center_person($1, 'p1', null)`, [C]], [`select leave_out_planning_center_person($1, 'p1')`, [C]]]) {
      const r = await q.try(sql, args);
      assert.equal(r.ok, false, `${who}: ${sql}`); assert.match(r.error, /church admin/);
    }
    assert.equal((await q(`select count(*)::int n from planning_center_positions where church_id = $1`, [C]))[0].n, 0, `${who} reads no positions`);
  }
}));
