// MF-021: the read-only Planning Center import (0026, MF-D-29, MF-D-37). The server hands the database a
// snapshot shaped like what Planning Center returned for the fictional dev org (Vigilem Church, 9 Dec 2026);
// every write happens in the database, as the signed-in admin, with the checks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON, USERS } from './helpers.js';

after(end);
const ORG = '551148';
const sign = async (q, who) => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal: 'aal2' })]);
};

// Riverbend connected to the dev org, and an unlinked MissionForm person who shares a name with a Planning Center one.
async function connect(q) {
  const [c] = await q(`update integration_connections set external_org_id = $2, external_org_name = 'Vigilem Church', status = 'active'
    where church_id = $1 and provider = 'planning_center' returning id`, [CHURCH.riverbend, ORG]);
  await q(`insert into integration_secrets (connection_id, token_ciphertext, key_version) values ($1, '\\x00ff'::bytea, 1)
    on conflict (connection_id) do nothing`, [c.id]);
  await q(`insert into people (church_id, display_name) values ($1, 'Lee Tran')`, [CHURCH.riverbend]);
}

const person = (id, first, last, extra = {}) => ({ id, first_name: first, last_name: last, child: false, status: 'active', passed_background_check: false, ...extra });
const snapshot = (members) => ({
  people: [person('206883612', 'Marcus', 'Hale', { passed_background_check: true }), person('206883610', 'Lee', 'Tran'),
           person('206883597', 'Sam', 'Okafor'), person('206883700', 'Mateo', 'Morales', { child: true })],
  teams: [{ id: '7677934', name: 'Production', positions: [{ id: '40535269', name: 'Producer' }, { id: '40535266', name: 'Audio' }], members },
          { id: '7677941', name: 'Greeters', positions: [{ id: '40535294', name: 'Greeter' }], members: [] }],
});
const PROD_MEMBERS = [{ person: '206883612', position: '40535269' }, { person: '206883610', position: '40535266' }, { person: '206883597', position: '40535266' }];

async function sync(q, snap) {
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [CHURCH.riverbend]);
  const [{ counts }] = await q(`select apply_planning_center_snapshot($1, $2, $3, '[]') as counts`, [CHURCH.riverbend, run, JSON.stringify(snap)]);
  return { run, counts };
}

test('first sync: adults come in by Planning Center ID, children are skipped, same names wait for the admin, teams wait to be linked', () => as('owner', async (q) => {
  await connect(q);
  await sign(q, 'dana');
  const { run, counts } = await sync(q, snapshot(PROD_MEMBERS));
  assert.deepEqual({ ...counts }, { people_seen: 4, people_added: 2, people_held: 1, children_skipped: 1, teams_seen: 2, teams_waiting: 2,
    servings_opened: 0, servings_ended: 0, background_checks: 1 });
  const [r] = await q(`select outcome, finished_at is not null as done from sync_runs where id = $1`, [run]);
  assert.deepEqual(r, { outcome: 'partial', done: true }, 'teams waiting for the admin make the run partial, and visible');

  const held = await q(`select name, held_reason from planning_center_people where person_id is null`);
  assert.deepEqual(held, [{ name: 'Lee Tran', held_reason: 'same_name' }], 'never matched on name alone');
  assert.equal((await q(`select count(*)::int n from planning_center_people where name = 'Mateo Morales'`))[0].n, 0, 'children are not imported');
  const links = await q(`select external_id from external_ids where external_type = 'Person' and external_org_id = '551148' order by 1`);
  assert.deepEqual(links.map(l => l.external_id), ['206883597', '206883612']);

  // The background check is Planning Center's, recorded as Planning Center's.
  const [bg] = await q(`select s.status, s.source, s.recorded_by from safeguarding_records s join people p on p.id = s.person_id
    where p.display_name = 'Marcus Hale' and s.item = 'background_check'`);
  assert.deepEqual(bg, { status: 'complete', source: 'planning_center', recorded_by: null });
}));

test('linking a team brings its members in as already serving; they wait in the pathways queue, never enrolled', () => as('owner', async (q) => {
  await connect(q);
  await sign(q, 'dana');
  await sync(q, snapshot(PROD_MEMBERS));
  const [{ applied }] = await q(`select link_planning_center_team($1, '7677934', null, $2, 'Production') as applied`, [CHURCH.riverbend, ID.riverbendFI]);
  assert.equal(applied.opened, 2, 'Marcus and Sam; Lee is held until matched');
  const roles = await q(`select r.name from serving_roles r join teams t on t.id = r.team_id where t.name = 'Production' and t.church_id = $1 order by 1`, [CHURCH.riverbend]);
  assert.deepEqual(roles.map(r => r.name), ['Audio', 'Producer'], 'positions become serving roles on the linked team');

  const queue = await q(`select person_name, role_name from pathways_queue($1)`, [CHURCH.riverbend]);
  assert.deepEqual(queue, [{ person_name: 'Sam Okafor', role_name: 'Audio' }, { person_name: 'Marcus Hale', role_name: 'Producer' }]);
  assert.equal((await q(`select count(*)::int n from enrollments e join people p on p.id = e.person_id where p.display_name in ('Marcus Hale', 'Sam Okafor')`))[0].n, 0,
    'nobody is enrolled automatically');

  // A leader says "not now" for Sam: he leaves the queue, and the decision can't be taken back by editing it.
  const [sam] = await q(`select serving_id from pathways_queue($1) where person_name = 'Sam Okafor'`, [CHURCH.riverbend]);
  await q(`insert into pathway_queue_decisions (church_id, serving_id, decision, decided_by) values ($1, $2, 'not_now', $3)`, [CHURCH.riverbend, sam.serving_id, PERSON.dana]);
  assert.deepEqual((await q(`select person_name from pathways_queue($1)`, [CHURCH.riverbend])).map(r => r.person_name), ['Marcus Hale']);
  assert.equal((await q.try(`delete from pathway_queue_decisions`)).ok, false);

  // The admin matches the held Lee Tran to the existing person; he's placed at once (0027).
  const [lee] = await q(`select id from people where display_name = 'Lee Tran' and church_id = $1`, [CHURCH.riverbend]);
  await q(`select match_planning_center_person($1, '206883610', $2)`, [CHURCH.riverbend, lee.id]);
  assert.equal((await q(`select count(*)::int n from servings where person_id = $1 and ended_at is null`, [lee.id]))[0].n, 1);
  const { counts } = await sync(q, snapshot(PROD_MEMBERS));
  assert.equal(counts.servings_opened, 0);
  assert.equal(counts.people_added, 0, 'a second sync adds nobody twice');
  assert.equal(counts.background_checks, 0, 'an unchanged background check adds no new record');
}));

test('Planning Center removing someone from a position ends their serving; history stays', () => as('owner', async (q) => {
  await connect(q);
  await sign(q, 'dana');
  await sync(q, snapshot(PROD_MEMBERS));
  await q(`select link_planning_center_team($1, '7677934', null, $2, 'Production')`, [CHURCH.riverbend, ID.riverbendFI]);
  const { counts } = await sync(q, snapshot(PROD_MEMBERS.filter(m => m.person !== '206883597')));
  assert.equal(counts.servings_ended, 1);
  const rows = await q(`select s.ended_at is not null as ended from servings s join people p on p.id = s.person_id where p.display_name = 'Sam Okafor'`);
  assert.deepEqual(rows, [{ ended: true }], 'the row is ended, not deleted');
  assert.equal((await q(`select count(*)::int n from pathways_queue($1) where person_name = 'Sam Okafor'`, [CHURCH.riverbend]))[0].n, 0);
}));

test('only a church admin syncs, links or reads the tokens; another church sees nothing', () => as('owner', async (q) => {
  await connect(q);
  await sign(q, 'dana');
  const { run } = await sync(q, snapshot(PROD_MEMBERS));
  const [t] = await q(`select external_org_id, token_ciphertext is not null as sealed from planning_center_tokens($1)`, [CHURCH.riverbend]);
  assert.deepEqual(t, { external_org_id: ORG, sealed: true }, 'the admin’s request gets the encrypted tokens for the server to open');

  for (const who of ['jordan', 'ben', 'elena']) {
    await sign(q, who);
    for (const [sql, args] of [[`select start_planning_center_sync($1)`, [CHURCH.riverbend]], [`select * from planning_center_tokens($1)`, [CHURCH.riverbend]],
      [`select apply_planning_center_snapshot($1, $2, '{}', '[]')`, [CHURCH.riverbend, run]],
      [`select link_planning_center_team($1, '7677934', null, $2, 'X')`, [CHURCH.riverbend, ID.riverbendFI]]]) {
      const r = await q.try(sql, args);
      assert.equal(r.ok, false, `${who}: ${sql}`); assert.match(r.error, /church admin/);
    }
    assert.equal((await q.try(`insert into servings (church_id, person_id, serving_role_id) select church_id, $1, id from serving_roles limit 1`, [PERSON.jordan])).ok, false,
      'nobody writes servings directly');
  }
  await sign(q, 'elena');
  for (const t of ['planning_center_people', 'planning_center_teams', 'servings', 'pathway_queue_decisions']) {
    assert.equal((await q(`select count(*)::int n from ${t} where church_id = $1`, [CHURCH.riverbend]))[0].n, 0, `elena reads no Riverbend ${t}`);
  }
}));

test('a failed sync is recorded with its reason, and a new run can start', () => as('owner', async (q) => {
  await connect(q);
  await sign(q, 'dana');
  const [{ run }] = await q(`select start_planning_center_sync($1) as run`, [CHURCH.riverbend]);
  assert.equal((await q.try(`select start_planning_center_sync($1)`, [CHURCH.riverbend])).ok, false, 'one run at a time');
  await q(`select fail_planning_center_sync($1, $2, 'Planning Center returned 503', '[]')`, [CHURCH.riverbend, run]);
  const [r] = await q(`select outcome, diagnostics from sync_runs where id = $1`, [run]);
  assert.equal(r.outcome, 'failed');
  assert.equal(r.diagnostics.at(-1).reason, 'Planning Center returned 503');
  assert.ok((await q(`select start_planning_center_sync($1) as r`, [CHURCH.riverbend]))[0].r, 'retry is allowed');
}));
