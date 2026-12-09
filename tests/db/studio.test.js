// MF-015: the pathway studio. Drafts are edited, published versions stay frozen, a published change reaches new people,
// and moving everyone already on a pathway is an admin's recorded choice that never rewrites what they've done.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH } from './helpers.js';

after(end);
const FI = '12000000-0000-4000-8000-000000000001', GREETER = '14000000-0000-4000-8000-000000000001';
const U = { dana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002' };
const P = { dana: '20000000-0000-4000-8000-000000000001', sam: '20000000-0000-4000-8000-000000000006', jordan: '20000000-0000-4000-8000-000000000004' };
const tv = (family) => `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = '${family}' and v.version = 1)`;
const who = (q, user, aal = 'aal2') => q(`select set_config('request.jwt.claims', '{"sub":"${user}","aal":"${aal}"}', true)`);

async function setUp(q) {
  await q(`set local role authenticated`); await who(q, U.dana);
  await q(`select adopt_template(${tv('church_wide')}, $1)`, [CHURCH.riverbend]);
  await q(`select adopt_template(${tv('first_impressions')}, $1, $2)`, [CHURCH.riverbend, FI]);
  const [{ f }] = await q(`select build_pathway_from_template($1, ${tv('church_wide')}) as f`, [CHURCH.riverbend]);
  await q(`select publish_pathway_version($1)`, [f]);
  const [{ r }] = await q(`select build_pathway_from_template($1, ${tv('first_impressions')}, $2) as r`, [CHURCH.riverbend, GREETER]);
  await q(`select publish_pathway_version($1)`, [r]);
  const [{ pathway }] = await q(`select pathway_id as pathway from pathway_versions where id = $1`, [r]);
  return { foundation: f, role: r, pathway };
}
const defOf = async (q, v) => (await q(`select definition from pathway_versions where id = $1`, [v]))[0].definition;
const keys = async (q, enr) => (await q(`select activity_key from pathway_progress($1) where source = 'pathway'`, [enr])).map((r) => r.activity_key);
// A copy of a definition with the first step of the first stage renamed and a new step added to the last stage.
const edited = (def) => {
  const d = structuredClone(def);
  d.stages[0].activities[0].title = 'Greeting a first-time guest, revised';
  d.stages.at(-1).activities.push({ key: 'coffee_with_team', kind: 'lesson', title: 'Coffee with the team' });
  return d;
};

test('editing a published pathway opens one draft copy; the published version stays frozen', () => as('owner', async (q) => {
  const { role, pathway } = await setUp(q);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  assert.notEqual(d, role);
  assert.deepEqual(await defOf(q, d), await defOf(q, role));
  const [{ d2 }] = await q(`select pathway_draft($1) as d2`, [pathway]);
  assert.equal(d2, d, 'a second edit reuses the open draft');
  await q(`select save_pathway_draft($1, $2)`, [d, edited(await defOf(q, role))]);
  assert.equal((await defOf(q, d)).stages[0].activities[0].title, 'Greeting a first-time guest, revised');
  const frozen = await q.try(`select save_pathway_draft($1, $2)`, [role, edited(await defOf(q, role))]);
  assert.equal(frozen.ok, false);
  assert.match(frozen.error, /only a draft can be edited/);
}));

test('only admins and staff edit and publish pathways', () => as('owner', async (q) => {
  const { pathway } = await setUp(q);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  await who(q, U.ben);
  const save = await q.try(`select save_pathway_draft($1, $2)`, [d, { stages: [] }]);
  assert.equal(save.ok, false);
  const pub = await q.try(`select publish_pathway_version($1)`, [d]);
  assert.ok(!pub.ok || (await q(`select status from pathway_versions where id = $1`, [d]))[0].status === 'draft');
  const dup = await q.try(`select duplicate_pathway($1, $2, 'x')`, [pathway, GREETER]);
  assert.equal(dup.ok, false);
}));

test('every step needs a title', () => as('owner', async (q) => {
  const { role, pathway } = await setUp(q);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  const def = await defOf(q, role); def.stages[0].activities[0].title = '  ';
  const r = await q.try(`select save_pathway_draft($1, $2)`, [d, def]);
  assert.equal(r.ok, false);
  assert.match(r.error, /needs a title/);
}));

test('a published change reaches people who start after it; people already on it keep their version', () => as('owner', async (q) => {
  const { role, pathway } = await setUp(q);
  const [{ sam }] = await q(`select enroll($1, $2) as sam`, [role, P.sam]);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  await q(`select save_pathway_draft($1, $2)`, [d, edited(await defOf(q, role))]);
  await q(`select publish_pathway_version($1)`, [d]);
  const [{ jordan }] = await q(`select enroll($1, $2) as jordan`, [d, P.dana]);   // someone not yet on the role (0022: one journey per role)
  assert.ok(!(await keys(q, sam)).includes('coffee_with_team'), 'Sam stays on the version he started');
  assert.ok((await keys(q, jordan)).includes('coffee_with_team'), 'Jordan starts on the new version');
}));

test('moving everyone is recorded, keeps what they did, and changes nothing already written', () => as('owner', async (q) => {
  const { role, pathway } = await setUp(q);
  const [{ sam }] = await q(`select enroll($1, $2) as sam`, [role, P.sam]);
  // Sam finishes his foundations' first step and the role pathway's first open step is recorded later; here we only
  // need one done step on the role pathway, so record it as an import would (no signed-in user).
  const [first] = await q(`select activity_key from pathway_progress($1) where source = 'pathway' order by stage_pos, pos limit 1`, [sam]);
  await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`);
  await q(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, $3, 'completed', $4)`, [CHURCH.riverbend, sam, first.activity_key, P.sam]);
  await q(`set local role authenticated`); await who(q, U.dana);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  await q(`select save_pathway_draft($1, $2)`, [d, edited(await defOf(q, role))]);
  await q(`select publish_pathway_version($1)`, [d]);

  const [{ n }] = await q(`select move_everyone($1, $2) as n`, [role, d]);
  assert.equal(n, 1);
  const prog = await q(`select activity_key, state from pathway_progress($1) where source = 'pathway'`, [sam]);
  assert.ok(prog.some((r) => r.activity_key === 'coffee_with_team'), 'Sam now follows the new version');
  assert.equal(prog.find((r) => r.activity_key === first.activity_key).state, 'done', 'what Sam did still counts');
  const [e] = await q(`select pathway_version_id from enrollments where id = $1`, [sam]);
  assert.equal(e.pathway_version_id, role, 'the enrollment row itself never changes');
  const [m] = await q(`select from_version_id, to_version_id, moved_by from enrollment_moves where enrollment_id = $1`, [sam]);
  assert.deepEqual(m, { from_version_id: role, to_version_id: d, moved_by: P.dana });
  await q(`reset role`);
  const [a] = await q(`select action, actor from audit_log where table_name = 'enrollment_moves' order by id desc limit 1`);
  assert.deepEqual(a, { action: 'insert', actor: U.dana });
  for (const sql of [`update enrollment_moves set to_version_id = from_version_id`, `delete from enrollment_moves`]) {
    const r = await q.try(sql); assert.equal(r.ok, false, sql);
  }
}));

test('moves stay inside one pathway, land on a published version, and are an admin’s call', () => as('owner', async (q) => {
  const { foundation, role, pathway } = await setUp(q);
  await q(`select enroll($1, $2)`, [role, P.sam]);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  const toDraft = await q.try(`select move_everyone($1, $2)`, [role, d]);
  assert.equal(toDraft.ok, false); assert.match(toDraft.error, /published version/);
  const across = await q.try(`select move_everyone($1, $2)`, [role, foundation]);
  assert.equal(across.ok, false); assert.match(across.error, /same pathway/);
  await q(`select publish_pathway_version($1)`, [d]);
  await who(q, U.ben);
  const ben = await q.try(`select move_everyone($1, $2)`, [role, d]);
  assert.equal(ben.ok, false, 'a ministry leader cannot move everyone');
}));

test('duplicating makes a draft pathway for another role; foundations are never copied', () => as('owner', async (q) => {
  const { foundation, pathway } = await setUp(q);
  const [{ team }] = await q(`insert into teams (church_id, ministry_id, name) values ($1, $2, 'Parking') returning id as team`, [CHURCH.riverbend, FI]);
  const [{ usher }] = await q(`insert into serving_roles (church_id, team_id, name) values ($1, $2, 'Parking host') returning id as usher`, [CHURCH.riverbend, team]);
  const [{ copy }] = await q(`select duplicate_pathway($1, $2, 'Parking host') as copy`, [pathway, usher]);
  const [v] = await q(`select version, status from pathway_versions where pathway_id = $1`, [copy]);
  assert.deepEqual(v, { version: 1, status: 'draft' });
  const again = await q.try(`select duplicate_pathway($1, $2, 'again')`, [pathway, usher]);
  assert.equal(again.ok, false); assert.match(again.error, /already has a pathway/);
  const [{ fp }] = await q(`select pathway_id as fp from pathway_versions where id = $1`, [foundation]);
  const f = await q.try(`select duplicate_pathway($1, $2, 'x')`, [fp, usher]);
  assert.equal(f.ok, false); assert.match(f.error, /can.t be copied/);
}));

test('an archived pathway takes no one new; people on it keep their history', () => as('owner', async (q) => {
  const { role, pathway } = await setUp(q);
  const [{ sam }] = await q(`select enroll($1, $2) as sam`, [role, P.sam]);
  await q(`update pathways set archived_at = now() where id = $1`, [pathway]);
  const r = await q.try(`select enroll($1, $2)`, [role, P.jordan]);
  assert.equal(r.ok, false); assert.match(r.error, /archived/);
  assert.ok((await keys(q, sam)).length > 0, 'Sam still sees his journey');
}));

test('preview shows a volunteer’s first view: foundations first and open, the rest waiting, nothing enrolled', () => as('owner', async (q) => {
  const { role } = await setUp(q);
  const before = (await q(`select count(*)::int n from enrollments`))[0].n;
  const rows = await q(`select source, state from pathway_preview($1)`, [role]);
  assert.equal(rows[0].source, 'foundation');
  assert.equal(rows[0].state, 'available');
  assert.ok(rows.filter((r) => r.source === 'pathway').every((r) => r.state === 'locked'));
  assert.equal((await q(`select count(*)::int n from enrollments`))[0].n, before);
}));
