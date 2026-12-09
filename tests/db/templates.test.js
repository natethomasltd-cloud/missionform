// MF-012: master templates and adoption. Starter content becomes the church's own knowledge, in review, and reaches
// volunteers only when a named approver approves it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, PERSON } from './helpers.js';

after(end);
const FI = '12000000-0000-4000-8000-000000000001';
const version = (family) => `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = '${family}' and v.version = 1)`;
const claims = (sub, aal = 'aal2') => `select set_config('request.jwt.claims', '{"sub":"${sub}","aal":"${aal}"}', true)`;

test('every member can read the master templates; nobody signed in can change them', () => as('jordan', async (q) => {
  const masters = await q(`select t.family from templates t where t.church_id is null order by 1`);
  assert.deepEqual([...new Set(masters.map((m) => m.family))], ['church_wide', 'discipleship_connections', 'first_impressions', 'leadership', 'next_gen', 'production', 'safety', 'worship']);
  assert.equal((await q.try(`update templates set title = 'x' where church_id is null`)).count ?? 0, 0);
  assert.equal((await q.try(`insert into template_versions (template_id, version, definition) select id, 9, '{"documents":[],"stages":[]}' from templates where church_id is null limit 1`)).ok, false);
}, { aal: 'aal1' }));

test('master starter content names no church and no person', () => as('owner', async (q) => {
  const [{ text }] = await q(`select string_agg(definition::text, ' ') as text from template_versions`);
  for (const name of ['Riverbend', 'Cedar Hill', 'Daniel', 'Grace', 'Maria', 'Elena', 'Jordan', 'Sam', 'Ana', 'Lee', 'Chris', 'Ben']) assert.ok(!new RegExp(`\\b${name}\\b`).test(text), `starter content mentions ${name}`);
}));

test('adopting the foundations gives the church its own documents, all starter, all waiting for review', () => as('dana', async (q) => {
  const [{ made }] = await q(`select adopt_template(${version('church_wide')}, $1) as made`, [CHURCH.riverbend]);
  assert.equal(made, 4);
  const docs = await q(`select k.title, k.category, k.owner_person_id, r.status, r.origin from knowledge_records k
    join knowledge_revisions r on r.record_id = k.id where k.church_id = $1 and k.source_key is not null order by k.title`, [CHURCH.riverbend]);
  assert.equal(docs.length, 4);
  for (const d of docs) assert.deepEqual([d.status, d.origin, d.owner_person_id], ['in_review', 'starter', PERSON.dana]);
  const [{ n }] = await q(`select count(*)::int as n from template_adoptions where church_id = $1`, [CHURCH.riverbend]);
  assert.equal(n, 1);
}));

test('adopting again changes nothing; shared foundations are never duplicated', () => as('dana', async (q) => {
  await q(`select adopt_template(${version('church_wide')}, $1)`, [CHURCH.riverbend]);
  const [{ made }] = await q(`select adopt_template(${version('church_wide')}, $1) as made`, [CHURCH.riverbend]);
  assert.equal(made, 0);
  const [{ n }] = await q(`select count(*)::int as n from knowledge_records where church_id = $1 and source_key is not null`, [CHURCH.riverbend]);
  assert.equal(n, 4);
}));

test('volunteers see nothing from a template until a named approver approves it', () => as('owner', async (q) => {
  await q(`set local role authenticated`);
  await q(claims('00000000-0000-4000-8000-000000000001'));                       // Dana adopts
  await q(`select adopt_template(${version('church_wide')}, $1)`, [CHURCH.riverbend]);
  await q(claims('00000000-0000-4000-8000-000000000004', 'aal1'));              // Jordan looks
  assert.equal((await q(`select c.record_id from current_knowledge c join knowledge_records k on k.id = c.record_id where k.source_key is not null`)).length, 0);
  await q(claims('00000000-0000-4000-8000-000000000001'));                       // Dana, named for belief, approves "Who we are"
  const r = await q.try(`update knowledge_revisions r set status = 'approved', approved_by = $1 from knowledge_records k
    where k.id = r.record_id and k.source_key = 'who' and k.church_id = $2`, [PERSON.dana, CHURCH.riverbend]);
  assert.equal(r.count, 1, r.error);
  await q(claims('00000000-0000-4000-8000-000000000004', 'aal1'));
  const seen = await q(`select k.source_key from current_knowledge c join knowledge_records k on k.id = c.record_id where k.source_key is not null`);
  assert.deepEqual(seen.map((s) => s.source_key), ['who']);
}));

test('a ministry template needs its ministry, and its documents land there for that ministry’s approvers', () => as('owner', async (q) => {
  await q(`set local role authenticated`);
  await q(claims('00000000-0000-4000-8000-000000000001'));
  const noMinistry = await q.try(`select adopt_template(${version('first_impressions')}, $1)`, [CHURCH.riverbend]);
  assert.equal(noMinistry.ok, false);
  assert.match(noMinistry.error, /choose the ministry/);
  await q(`select adopt_template(${version('first_impressions')}, $1, $2)`, [CHURCH.riverbend, FI]);
  const [doc] = await q(`select k.ministry_id, r.id as rev from knowledge_records k join knowledge_revisions r on r.record_id = k.id where k.source_key = 'fi_greet' and k.church_id = $1`, [CHURCH.riverbend]);
  assert.equal(doc.ministry_id, FI);
  await q(claims('00000000-0000-4000-8000-000000000002', 'aal1'));              // Ben, named for First Impressions culture
  const r = await q.try(`update knowledge_revisions set status = 'approved', approved_by = $2 where id = $1`, [doc.rev, PERSON.ben]);
  assert.equal(r.count, 1, r.error);
}));

test('only church admins and staff, with the second factor, adopt templates', async () => {
  await as('ben', async (q) => {
    const r = await q.try(`select adopt_template(${version('church_wide')}, $1)`, [CHURCH.riverbend]);
    assert.equal(r.ok, false); assert.equal(r.code, '42501');
  }, { aal: 'aal1' });
  await as('dana', async (q) => {
    const r = await q.try(`select adopt_template(${version('church_wide')}, $1)`, [CHURCH.riverbend]);
    assert.equal(r.ok, false); assert.equal(r.code, '42501');
  }, { aal: 'aal1' });
  await as('elena', async (q) => {
    const r = await q.try(`select adopt_template(${version('church_wide')}, $1)`, [CHURCH.riverbend]);
    assert.equal(r.ok, false, 'Cedar Hill’s admin adopted into Riverbend');
  });
});

test('nobody can write an adoption record directly', () => as('dana', async (q) => {
  const r = await q.try(`insert into template_adoptions (church_id, template_version_id) values ($1, ${version('next_gen')})`, [CHURCH.riverbend]);
  assert.equal(r.ok, false);
}));

test('the Worship, Production and Safety tracks adopt and build into pathways; shared lessons come over once', () => as('owner', async (q) => {
  const tv = (name) => `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.name = '${name}' and v.version = 1)`;
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true)`);
  const FI = '12000000-0000-4000-8000-000000000001';
  await q(`select adopt_template((select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'church_wide'), $1)`, [CHURCH.riverbend]);
  const [{ f }] = await q(`select build_pathway_from_template($1, (select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'church_wide')) as f`, [CHURCH.riverbend]);
  await q(`select publish_pathway_version($1)`, [f]);
  const [{ n: vocal }] = await q(`select adopt_template(${tv('worship_vocalist')}, $1, $2) as n`, [CHURCH.riverbend, FI]);
  const [{ n: band }] = await q(`select adopt_template(${tv('worship_musician')}, $1, $2) as n`, [CHURCH.riverbend, FI]);
  assert.equal(vocal, 6);
  assert.equal(band, 2, 'the four lessons shared with the vocalist track are not duplicated');
  const [{ n: safety }] = await q(`select adopt_template(${tv('safety_team')}, $1, $2) as n`, [CHURCH.riverbend, FI]);
  assert.equal(safety, 7);
  const [{ v }] = await q(`select build_pathway_from_template($1, ${tv('safety_team')}, $2) as v`, [CHURCH.riverbend, '14000000-0000-4000-8000-000000000001']);
  await q(`select publish_pathway_version($1)`, [v]);
  const steps = await q(`select a.activity_key from pathway_versions pv, pathway_activities(pv.definition) a where pv.id = $1`, [v]);
  assert.ok(steps.some((s) => s.activity_key === 'safe_medical') && !steps.some((s) => s.activity_key === 'who'), 'role lessons in, foundations left to the foundations pathway');
  const statuses = await q(`select distinct r.status from knowledge_records k join knowledge_revisions r on r.record_id = k.id where k.church_id = $1 and k.source_key like 'safe_%'`, [CHURCH.riverbend]);
  assert.deepEqual(statuses.map((s) => s.status), ['in_review'], 'starter content waits for the church’s approvers');
}));

test('the Discipleship & Connections and Leadership tracks adopt and build; the shared safeguarding lesson comes over once', () => as('owner', async (q) => {
  const tv = (name) => `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.name = '${name}' and v.version = 1)`;
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true)`);
  const FI = '12000000-0000-4000-8000-000000000001';
  const CW = `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'church_wide')`;
  await q(`select adopt_template(${CW}, $1)`, [CHURCH.riverbend]);
  const [{ f }] = await q(`select build_pathway_from_template($1, ${CW}) as f`, [CHURCH.riverbend]);
  await q(`select publish_pathway_version($1)`, [f]);
  const adopt = async (name) => (await q(`select adopt_template(${tv(name)}, $1, $2) as n`, [CHURCH.riverbend, FI]))[0].n;
  assert.equal(await adopt('discipleship_group_leader'), 6);
  assert.equal(await adopt('connections_guest_followup'), 3, 'heart, listening and safeguarding limits are shared with the group leader track');
  assert.equal(await adopt('leadership_team_leader'), 5, 'the safeguarding limits lesson is shared with Discipleship');
  assert.equal(await adopt('leadership_mentor'), 3, 'shepherding and readiness are shared with the team leader track');
  const [{ v }] = await q(`select build_pathway_from_template($1, ${tv('leadership_mentor')}, $2) as v`, [CHURCH.riverbend, '14000000-0000-4000-8000-000000000001']);
  await q(`select publish_pathway_version($1)`, [v]);
  const steps = (await q(`select a.activity_key from pathway_versions pv, pathway_activities(pv.definition) a where pv.id = $1`, [v])).map((s) => s.activity_key);
  for (const k of ['ld_mentor', 'ld_shadow', 'ld_feedback', 'dc_care_limits', 'mentor', 'convo']) assert.ok(steps.includes(k), k);
  const [{ category }] = await q(`select category from knowledge_records where church_id = $1 and source_key = 'dc_care_limits'`, [CHURCH.riverbend]);
  assert.equal(category, 'safeguarding', 'needs the safeguarding approver');
}));
