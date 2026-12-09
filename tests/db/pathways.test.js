// MF-014: the pathway engine. Built from adopted templates, published after checks, pinned to enrollments,
// foundations shared and never repeated, progress recorded only by the right person and only in order.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, PERSON } from './helpers.js';

after(end);
const FI = '12000000-0000-4000-8000-000000000001', GREETER = '14000000-0000-4000-8000-000000000001';
const U = { dana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002', maria: '00000000-0000-4000-8000-000000000003', jordan: '00000000-0000-4000-8000-000000000004', sam: '00000000-0000-4000-8000-000000000006' };
const SAM = '20000000-0000-4000-8000-000000000006';
const tv = (family) => `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = '${family}' and v.version = 1)`;
const who = (q, user, aal = 'aal2') => q(`select set_config('request.jwt.claims', '{"sub":"${user}","aal":"${aal}"}', true)`);

// As Dana: adopt the foundations and First Impressions, build and publish both pathways. Returns the role version.
async function setUp(q) {
  await q(`set local role authenticated`); await who(q, U.dana);
  await q(`select adopt_template(${tv('church_wide')}, $1)`, [CHURCH.riverbend]);
  await q(`select adopt_template(${tv('first_impressions')}, $1, $2)`, [CHURCH.riverbend, FI]);
  const [{ f }] = await q(`select build_pathway_from_template($1, ${tv('church_wide')}) as f`, [CHURCH.riverbend]);
  await q(`select publish_pathway_version($1)`, [f]);
  const [{ r }] = await q(`select build_pathway_from_template($1, ${tv('first_impressions')}, $2) as r`, [CHURCH.riverbend, GREETER]);
  await q(`select publish_pathway_version($1)`, [r]);
  return { foundation: f, role: r };
}
const record = (q, enr, key, kind, by) => q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, $3, $4, $5) returning id`, [CHURCH.riverbend, enr, key, kind, by]);
const states = async (q, enr) => Object.fromEntries((await q(`select activity_key, state from pathway_progress($1)`, [enr])).map((r) => [r.activity_key, r.state]));

test('a role pathway builds on the foundation and leaves out what the foundation covers', () => as('owner', async (q) => {
  const { foundation, role } = await setUp(q);
  const [f] = await q(`select definition from pathway_versions where id = $1`, [foundation]);
  const [r] = await q(`select definition from pathway_versions where id = $1`, [role]);
  assert.deepEqual(r.definition.foundations, [foundation]);
  const keys = (d) => d.stages.flatMap((s) => s.activities.map((a) => a.key));
  assert.deepEqual(keys(f.definition), ['welcome', 'who', 'why', 'care', 'expect']);
  assert.ok(!keys(r.definition).some((k) => keys(f.definition).includes(k)), 'role pathway repeats a foundation step');
  assert.ok(keys(r.definition).includes('fi_greet'));
  const greet = r.definition.stages.flatMap((s) => s.activities).find((a) => a.key === 'fi_greet');
  const [{ mine }] = await q(`select church_id = $2 as mine from knowledge_records where id = $1`, [greet.record, CHURCH.riverbend]);
  assert.equal(mine, true, 'lesson points at the church’s own record');
}));

test('enrolling puts the person on the foundation once, however many role pathways they join', () => as('owner', async (q) => {
  const { foundation, role } = await setUp(q);
  await who(q, U.ben, 'aal1');
  const [{ e }] = await q(`select enroll($1, $2, $3) as e`, [role, SAM, PERSON.maria]);
  await who(q, U.dana);
  const again = await q.try(`select enroll($1, $2)`, [role, SAM]);
  assert.match(again.error, /already on a pathway for this role/, 'the same role twice is refused (0022)');
  const n = await q(`select count(*)::int as n from enrollments where person_id = $1 and pathway_version_id = $2`, [SAM, foundation]);
  assert.equal(n[0].n, 1);
  assert.ok(e);
}));

test('foundation steps come first and stages run in order', () => as('owner', async (q) => {
  const { role } = await setUp(q);
  await who(q, U.ben, 'aal1');
  const [{ e }] = await q(`select enroll($1, $2, $3) as e`, [role, SAM, PERSON.maria]);
  const s = await states(q, e);
  assert.equal(s.welcome, 'available');   // steps in the first stage can be done in any order
  assert.equal(s.who, 'available');
  assert.equal(s.care, 'locked');         // the next stage waits for the whole first stage
  assert.equal(s.fi_greet, 'locked');     // role steps wait for the whole foundation
  await who(q, U.sam, 'aal1');            // Sam records his own first step
  const [{ fe }] = await q(`select source_enrollment as fe from pathway_progress($1) where activity_key = 'welcome'`, [e]);
  assert.equal((await record(q, fe, 'welcome', 'completed', SAM)).ok, true);
  assert.equal((await states(q, e)).care, 'locked', 'still waiting on who and why');
  const early = await record(q, fe, 'care', 'completed', SAM);
  assert.equal(early.ok, false);
  assert.match(early.error, /isn't available yet/);
  for (const k of ['who', 'why']) assert.equal((await record(q, fe, k, 'completed', SAM)).ok, true);
  assert.equal((await states(q, e)).care, 'available');
}));

test('a volunteer can’t record a demonstration; their mentor or a leader can', () => as('owner', async (q) => {
  const { role } = await setUp(q);
  const def = (await q(`select definition from pathway_versions where id = $1`, [role]))[0].definition;
  // Make the role steps reachable: mark Sam's foundation done as the owner (seeding), then everything before the mentor step.
  await q(`reset role`);
  const e = (await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`, [CHURCH.riverbend, SAM, role, PERSON.maria]))[0].id;
  const fdef = (await q(`select v.definition, v.id from pathway_versions v where v.id = ($1::jsonb ->> 0)::uuid`, [JSON.stringify(def.foundations)]))[0];
  const fe = (await q(`insert into enrollments (church_id, person_id, pathway_version_id) values ($1, $2, $3) returning id`, [CHURCH.riverbend, SAM, fdef.id]))[0].id;
  for (const st of fdef.definition.stages) for (const a of st.activities) await q(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, $3, 'completed', $4)`, [CHURCH.riverbend, fe, a.key, SAM]);
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, SAM]);
  const order = def.stages.flatMap((s) => s.activities);
  const mentorStep = order.find((a) => a.kind === 'mentor');
  for (const a of order.slice(0, order.indexOf(mentorStep))) await q(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, $3, 'completed', $4)`, [CHURCH.riverbend, e, a.key, SAM]);
  await q(`set local role authenticated`);
  await who(q, U.sam, 'aal1');
  const self = await record(q, e, mentorStep.key, 'demonstrated', SAM);
  assert.equal(self.ok, false);
  assert.match(self.error, /only their mentor or a leader/);
  await who(q, U.maria, 'aal1');
  const byMentor = await record(q, e, mentorStep.key, 'demonstrated', PERSON.maria);
  assert.equal(byMentor.ok, true, byMentor.error);
}));

test('only a leader records a leader conversation', () => as('owner', async (q) => {
  const { role } = await setUp(q);
  const def = (await q(`select definition from pathway_versions where id = $1`, [role]))[0].definition;
  const convo = def.stages.flatMap((s) => s.activities).find((a) => a.kind === 'convo');
  assert.ok(convo, 'template has a leader conversation');
  const [{ r }] = await q(`select activity_recorder($1) as r`, [convo.kind]);
  assert.equal(r, 'leader');
}));

test('publishing checks the definition', () => as('owner', async (q) => {
  await q(`set local role authenticated`); await who(q, U.dana);
  const [{ id: pw }] = await q(`insert into pathways (church_id, serving_role_id, name) values ($1, $2, 'Bad') returning id`, [CHURCH.riverbend, GREETER]);
  const bad = async (def, msg) => {
    const [{ id }] = await q(`insert into pathway_versions (church_id, pathway_id, version, definition) values ($1, $2, (select coalesce(max(version),0)+1 from pathway_versions where pathway_id = $2), $3) returning id`, [CHURCH.riverbend, pw, def]);
    const r = await q.try(`select publish_pathway_version($1)`, [id]);
    assert.equal(r.ok, false, `published: ${msg}`);
    assert.match(r.error, msg);
  };
  await bad({ stages: [{ key: 's', activities: [{ key: 'a' }, { key: 'a' }] }] }, /unique/);
  await bad({ stages: [{ key: 's', activities: [{ key: 'a', requires: ['b'] }, { key: 'b' }] }] }, /only require steps that come before/);
  await bad({ stages: [{ key: 's', activities: [{ key: 'a', record: '30000000-0000-4000-8000-000000000002' }] }] }, /aren't this church's/);
}));

test('publishing a new version changes nobody’s history', () => as('owner', async (q) => {
  const { role } = await setUp(q);
  await who(q, U.ben, 'aal1');
  const [{ e }] = await q(`select enroll($1, $2) as e`, [role, SAM]);
  await who(q, U.dana);
  const [{ v2 }] = await q(`select build_pathway_from_template($1, ${tv('first_impressions')}, $2) as v2`, [CHURCH.riverbend, GREETER]);
  await q(`select publish_pathway_version($1)`, [v2]);
  const [{ pinned }] = await q(`select pathway_version_id as pinned from enrollments where id = $1`, [e]);
  assert.equal(pinned, role);
  const edit = await q.try(`update pathway_versions set definition = '{"stages":[]}' where id = $1`, [role]);
  assert.equal(edit.ok, false);
}));

test('leaders see a person’s foundation progress as well as their role pathway', () => as('owner', async (q) => {
  const { role } = await setUp(q);
  await who(q, U.ben, 'aal1');
  const [{ e }] = await q(`select enroll($1, $2, $3) as e`, [role, SAM, PERSON.maria]);
  const sources = new Set((await q(`select source from pathway_progress($1)`, [e])).map((r) => r.source));
  assert.deepEqual([...sources].sort(), ['foundation', 'pathway']);
  await who(q, U.maria, 'aal1');     // the mentor too
  assert.ok((await q(`select 1 from pathway_progress($1) where source = 'foundation'`, [e])).length > 0);
  await who(q, U.jordan, 'aal1');    // another volunteer sees nothing
  assert.equal((await q(`select 1 from pathway_progress($1)`, [e])).length, 0);
}));

test('nothing is scored: progress has states, never numbers', () => as('owner', async (q) => {
  const cols = await q(`select parameter_name from information_schema.parameters where specific_name like 'pathway_progress%' and parameter_mode = 'OUT'`);
  assert.ok(!cols.some((c) => /score|percent|rank|rating/.test(c.parameter_name)));
}));
