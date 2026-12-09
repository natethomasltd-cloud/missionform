// 0019: documents included in pathways automatically, and Approve all (MF-D-30).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const FI = ID.riverbendFI, GREETER_PW = '50000000-0000-4000-8000-000000000001', GREETER_V1 = '51000000-0000-4000-8000-000000000001';
const signIn = async (q, user, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, aal })]); };
const DANA = '00000000-0000-4000-8000-000000000001', BEN = '00000000-0000-4000-8000-000000000002', ELENA = '00000000-0000-4000-8000-000000000005';
const doc = async (q, ministry, title, category = 'operational') =>
  (await q(`insert into knowledge_records (church_id, ministry_id, category, title) values ($1, $2, $3, $4) returning id`, [CHURCH.riverbend, ministry, category, title]))[0].id;
const rule = async (q, record, ministry, stage) =>
  (await q(`insert into pathway_includes (church_id, record_id, ministry_id, stage_key, added_by) values ($1, $2, $3, $4, my_person_id($1)) returning id`, [CHURCH.riverbend, record, ministry, stage]))[0].id;

test('a ministry rule reaches every pathway in that ministry as a new version; people stay where they are', () => as('owner', async (q) => {
  await signIn(q, DANA);
  const parking = await doc(q, FI, 'Parking lot welcome');
  const r = await rule(q, parking, FI, 'equip');
  const out = await q(`select pathway, outcome, version from apply_pathway_include($1)`, [r]);
  assert.deepEqual(out, [{ pathway: 'Greeter', outcome: 'published', version: 2 }]);
  const [v2] = await q(`select id, definition from pathway_versions where pathway_id = $1 and version = 2`, [GREETER_PW]);
  const acts = v2.definition.stages[0].activities;
  assert.deepEqual(acts.map((a) => a.title ?? a.key), ['welcome', 'Parking lot welcome'], 'no Equip stage here, so it joins the first stage with lessons, after its last lesson');
  assert.equal((await q(`select pathway_version_id from enrollments where id = $1`, [ID.jordanEnrollment]))[0].pathway_version_id, GREETER_V1, 'Jordan stays on version 1');
  assert.equal((await q(`select definition from pathway_versions where id = $1`, [GREETER_V1]))[0].definition.stages[0].activities.length, 1, 'version 1 never changed');
  assert.deepEqual(await q(`select outcome from apply_pathway_include($1)`, [r]), [{ outcome: 'already' }], 'applying again changes nothing');
}));

test('an open draft takes the document without being published; a new pathway built later gets it too', () => as('owner', async (q) => {
  await signIn(q, DANA);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [GREETER_PW]);
  const r = await rule(q, await doc(q, FI, 'Umbrella escorts'), FI, 'equip');
  assert.deepEqual(await q(`select outcome from apply_pathway_include($1)`, [r]), [{ outcome: 'draft' }]);
  const [dv] = await q(`select status, definition from pathway_versions where id = $1`, [d]);
  assert.equal(dv.status, 'draft', 'the builder publishes their draft when they are ready');
  assert.ok(JSON.stringify(dv.definition).includes('Umbrella escorts'));

  // A second First Impressions pathway, built from scratch in the studio's shape, picks up both rules on its first draft.
  const [{ role }] = await q(`insert into serving_roles (church_id, team_id, name) select church_id, team_id, 'Usher' from serving_roles where id = '14000000-0000-4000-8000-000000000001' returning id as role`);
  const [{ pw }] = await q(`insert into pathways (church_id, serving_role_id, name) values ($1, $2, 'Usher') returning id as pw`, [CHURCH.riverbend, role]);
  const [{ v }] = await q(`insert into pathway_versions (church_id, pathway_id, version, definition) values ($1, $2, 1, $3) returning id as v`,
    [CHURCH.riverbend, pw, { stages: [{ key: 'equip', name: 'Equip', activities: [{ key: 'seats', kind: 'lesson', title: 'Finding seats' }, { key: 'mentor', kind: 'mentor', title: 'Meet your mentor' }] }] }]);
  assert.equal((await q(`select include_in_draft($1) as n`, [v]))[0].n, 2, 'the seeded welcome rule and the new one');
  const [{ definition }] = await q(`select definition from pathway_versions where id = $1`, [v]);
  assert.deepEqual(definition.stages[0].activities.map((a) => a.kind), ['lesson', 'lesson', 'lesson', 'mentor'], 'lessons go before the mentor step');
}));

test('a church-wide rule goes to the foundations; a ministry’s document can’t be spread to other ministries', () => as('owner', async (q) => {
  await signIn(q, DANA);
  const wide = await doc(q, null, 'Child safety basics', 'safeguarding');
  const [{ f }] = await q(`insert into pathways (church_id, is_foundation, name) values ($1, true, 'Church-wide foundations') returning id as f`, [CHURCH.riverbend]);
  await q(`insert into pathway_versions (church_id, pathway_id, version, definition) values ($1, $2, 1, $3)`,
    [CHURCH.riverbend, f, { stages: [{ key: 'belong', name: 'Belong', activities: [{ key: 'who', kind: 'lesson', title: 'Who we are' }] }, { key: 'understand', name: 'Understand', activities: [{ key: 'care', kind: 'lesson', title: 'Care' }] }] }]);
  const r = await rule(q, wide, null, 'understand');
  assert.deepEqual(await q(`select pathway, outcome from apply_pathway_include($1)`, [r]), [{ pathway: 'Church-wide foundations', outcome: 'draft' }]);
  const [{ definition }] = await q(`select definition from pathway_versions where pathway_id = $1`, [f]);
  assert.deepEqual(definition.stages[1].activities.map((a) => a.title), ['Care', 'Child safety basics']);

  const other = (await q(`insert into ministries (church_id, name) values ($1, 'Worship') returning id`, [CHURCH.riverbend]))[0].id;
  const fiDoc = await doc(q, FI, 'Greeter radio codes');
  assert.match((await q.try(`insert into pathway_includes (church_id, record_id, ministry_id, stage_key, added_by) values ($1, $2, $3, 'equip', my_person_id($1))`, [CHURCH.riverbend, fiDoc, other])).error, /only be included in that ministry/);
  assert.equal((await q.try(`insert into pathway_includes (church_id, record_id, ministry_id, stage_key, added_by) values ($1, $2, $3, 'equip', my_person_id($1))`, [CHURCH.riverbend, wide, other])).ok, true, 'a church-wide document can go into one ministry’s pathways');
}));

test('rules are removed, never edited or deleted; only admins and staff make them', () => as('owner', async (q) => {
  await signIn(q, DANA);
  const r = await rule(q, await doc(q, FI, 'Name tags'), FI, 'equip');
  const lanyards = await doc(q, FI, 'Lanyards');
  assert.match((await q.try(`update pathway_includes set stage_key = 'grow' where id = $1`, [r])).error, /can.t be edited/);
  await q(`update pathway_includes set removed_at = now() where id = $1`, [r]);
  const [row] = await q(`select removed_by from pathway_includes where id = $1`, [r]);
  assert.equal(row.removed_by, PERSON.dana);
  assert.match((await q.try(`update pathway_includes set removed_at = null where id = $1`, [r])).error, /removed rule/);
  assert.equal((await q.try(`delete from pathway_includes where id = $1`, [r])).ok, false);
  await signIn(q, BEN);   // ministry leader: sees First Impressions rules, can't make them
  assert.ok((await q(`select count(*)::int n from pathway_includes where ministry_id = $1`, [FI]))[0].n >= 1);
  assert.equal((await q.try(`insert into pathway_includes (church_id, record_id, ministry_id, stage_key, added_by) values ($1, $2, $3, 'equip', my_person_id($1))`, [CHURCH.riverbend, lanyards, FI])).code, '42501');
  await signIn(q, ELENA);
  assert.equal((await q(`select count(*)::int n from pathway_includes where church_id = $1`, [CHURCH.riverbend]))[0].n, 0);
}));

test('Approve all approves what is waiting for you, by name, and leaves safety documents and blanks for their own review', () => as('owner', async (q) => {
  await signIn(q, DANA);
  await q(`select adopt_template((select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.name = 'safety_team'), $1, $2)`, [CHURCH.riverbend, FI]);
  await q(`select adopt_template((select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'church_wide'), $1)`, [CHURCH.riverbend]);
  const dry = await q(`select outcome, count(*)::int n from approve_all($1, p_dry_run => true) group by 1 order by 1`, [CHURCH.riverbend]);
  assert.ok(dry.some((r) => r.outcome === 'needs_own_review'), 'safety lessons held back');
  assert.ok(dry.some((r) => r.outcome === 'has_blanks'), 'starter lessons with [blanks] held back');
  assert.equal((await q(`select count(*)::int n from knowledge_revisions where church_id = $1 and status = 'approved' and decision_note = 'Approved with Approve all'`, [CHURCH.riverbend]))[0].n, 0, 'a dry run changes nothing');

  const all = await q(`select record_id, category, outcome from approve_all($1, true, true)`, [CHURCH.riverbend]);
  assert.ok(all.length > 0 && all.every((r) => r.outcome === 'approved' || r.outcome === 'refused'));
  const mine = await q(`select distinct approved_by from knowledge_revisions where church_id = $1 and decision_note = 'Approved with Approve all'`, [CHURCH.riverbend]);
  assert.deepEqual(mine, [{ approved_by: PERSON.dana }], 'every approval carries the approver’s name');
  // Ben is only named for First Impressions culture and operations: Approve all can't reach past that.
  await signIn(q, BEN);
  for (const r of await q(`select category from approve_all($1, true, true)`, [CHURCH.riverbend])) assert.notEqual(r.category, 'belief');
}));

test('blanks are found in text, not in lists', () => as('owner', async (q) => {
  const rows = await q(`select has_blanks('{"how":["a","b"],"why":"plain"}') a, has_blanks('{"how":["Call [your pastor]"]}') b, has_blanks('{"text":"Arrive by [call time]."}') c`);
  assert.deepEqual(rows, [{ a: false, b: true, c: true }]);
}));
