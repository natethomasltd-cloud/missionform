// Roles, knowledge approval, pinned pathway versions and append-only history.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);

test('only church admins change church structure', async () => {
  await as('jordan', async (q) => {
    assert.equal((await q.try(`insert into ministries (church_id, name) values ($1, 'Mine')`, [CHURCH.riverbend])).ok, false);
    assert.equal((await q.try(`update churches set name = 'Mine' where id = $1`, [CHURCH.riverbend])).count, 0);
    assert.ok((await q('select id from ministries')).length > 0, 'volunteers still read the structure');
  });
  await as('dana', async (q) => {
    assert.equal((await q.try(`insert into ministries (church_id, name) values ($1, 'Care')`, [CHURCH.riverbend])).ok, true);
  });
});

test('volunteers read approved knowledge only; ministry leaders read drafts in their ministry', async () => {
  await as('owner', async (q) => {
    await q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 2, '{"summary":"draft"}', 'authored')`,
      [CHURCH.riverbend, ID.welcomeRecord]);
    await q(`set local role authenticated`);
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004"}', true)`);
    assert.deepEqual((await q('select status from knowledge_revisions')).map(r => r.status), ['approved']);
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002"}', true)`);
    assert.deepEqual((await q('select status from knowledge_revisions order by revision')).map(r => r.status), ['approved', 'draft']);
  });
});

test('an approved revision cannot be edited or deleted; approving a new one supersedes it', () => as('ben', async (q) => {
  const edit = await q.try(`update knowledge_revisions set body = '{"summary":"edited"}' where record_id = $1 and revision = 1`, [ID.welcomeRecord]);
  assert.equal(edit.ok, false);
  assert.match(edit.error, /immutable/);
  const del = await q.try(`delete from knowledge_revisions where record_id = $1 and revision = 1`, [ID.welcomeRecord]);
  assert.ok(!del.ok || del.count === 0);

  await q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 2, '{"summary":"v2"}', 'authored')`,
    [CHURCH.riverbend, ID.welcomeRecord]);
  await q(`update knowledge_revisions set status = 'in_review' where record_id = $1 and revision = 2`, [ID.welcomeRecord]);
  const approve = await q.try(`update knowledge_revisions set status = 'approved', approved_by = $1 where record_id = $2 and revision = 2`,
    [PERSON.ben, ID.welcomeRecord]);
  assert.equal(approve.ok, true, approve.error);
  const states = await q(`select revision, status from knowledge_revisions where record_id = $1 order by revision`, [ID.welcomeRecord]);
  assert.deepEqual(states.map(s => s.status), ['superseded', 'approved']);
}));

test('nobody approves in someone else’s name', () => as('ben', async (q) => {
  await q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 2, '{}', 'authored')`, [CHURCH.riverbend, ID.welcomeRecord]);
  await q(`update knowledge_revisions set status = 'in_review' where record_id = $1 and revision = 2`, [ID.welcomeRecord]);
  const r = await q.try(`update knowledge_revisions set status = 'approved', approved_by = $1 where record_id = $2 and revision = 2`,
    [PERSON.dana, ID.welcomeRecord]);
  assert.equal(r.ok, false);
  assert.match(r.error, /approver must be the signed-in person/);
}));

test('an AI draft cannot become approved without a named person', () => as('owner', async (q) => {
  const r = await q.try(`insert into knowledge_revisions (church_id, record_id, revision, body, origin, status) values ($1, $2, 3, '{}', 'ai_draft', 'approved')`,
    [CHURCH.riverbend, ID.welcomeRecord]);
  assert.equal(r.ok, false);
}));

test('a published pathway version is frozen; changes go in a new version', () => as('dana', async (q) => {
  const r = await q.try(`update pathway_versions set definition = '{"stages":[]}' where id = $1`, [ID.greeterV1]);
  assert.equal(r.ok, false);
  assert.match(r.error, /frozen/);
  const v2 = await q.try(`insert into pathway_versions (church_id, pathway_id, version, definition) values ($1, $2, 2, '{"stages":[]}')`,
    [CHURCH.riverbend, ID.greeterPathway]);
  assert.equal(v2.ok, true, v2.error);
  const pinned = await q(`select pathway_version_id from enrollments where id = $1`, [ID.jordanEnrollment]);
  assert.equal(pinned[0].pathway_version_id, ID.greeterV1);
}));

test('a volunteer can’t record something twice, in someone else’s name, or rewrite it', () => as('jordan', async (q) => {
  const again = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'completed', $3)`,
    [CHURCH.riverbend, ID.jordanEnrollment, PERSON.jordan]);
  assert.equal(again.ok, false);
  assert.match(again.error, /already done/);
  const forged = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'demonstrated', $3)`,
    [CHURCH.riverbend, ID.jordanEnrollment, PERSON.maria]);
  assert.equal(forged.ok, false);
  const [seeded] = await q(`select id from activity_events where enrollment_id = $1`, [ID.jordanEnrollment]);
  const rewrite = await q.try(`update activity_events set kind = 'demonstrated' where id = $1`, [seeded.id]);
  assert.ok(!rewrite.ok || rewrite.count === 0);
}));

test('readiness is a leader’s decision, made as themselves, and never rewritten', async () => {
  await as('jordan', async (q) => {
    const r = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision) values ($1, $2, $3, 'ready')`,
      [CHURCH.riverbend, ID.jordanEnrollment, PERSON.jordan]);
    assert.equal(r.ok, false, 'a volunteer confirmed their own readiness');
  });
  await as('ben', async (q) => {
    const r = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'ready', 'Talked after second service') returning id`,
      [CHURCH.riverbend, ID.jordanEnrollment, PERSON.ben]);
    assert.equal(r.ok, true, r.error);
    const change = await q.try(`update readiness_confirmations set decision = 'not_yet' where id = $1`, [r.rows[0].id]);
    assert.ok(!change.ok || change.count === 0);
  });
});

test('an enrollment is visible to the person, their mentor and leaders, not other volunteers', async () => {
  for (const [who, sees] of [['jordan', 1], ['maria', 1], ['ben', 1], ['dana', 1], ['sam', 0]]) {
    await as(who, async (q) => {
      assert.equal((await q('select id from enrollments where id = $1', [ID.jordanEnrollment])).length, sees, `${who}`);
    });
  }
});

test('no score column exists anywhere', () => as('owner', async (q) => {
  const cols = await q(`select table_name, column_name from information_schema.columns where table_schema = 'public' and column_name ~ '(score|rank|rating|percent)'`);
  assert.deepEqual(cols, []);
}));

test('changes are audited and only admins read the audit', async () => {
  await as('dana', async (q) => {
    await q(`insert into ministries (church_id, name) values ($1, 'Care')`, [CHURCH.riverbend]);
    const rows = await q(`select actor, action from audit_log where table_name = 'ministries' and actor is not null`);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, 'insert');
  });
  await as('jordan', async (q) => assert.equal((await q('select id from audit_log')).length, 0));
});

test('a ministry leader has no say over another ministry’s volunteers', () => as('owner', async (q) => {
  const nextGen = '12000000-0000-4000-8000-000000000002';
  const [{ id: team }] = await q(`insert into teams (church_id, ministry_id, name) values ($1, $2, 'Elementary') returning id`, [CHURCH.riverbend, nextGen]);
  const [{ id: role }] = await q(`insert into serving_roles (church_id, team_id, name) values ($1, $2, 'Small group leader') returning id`, [CHURCH.riverbend, team]);
  const [{ id: path }] = await q(`insert into pathways (church_id, serving_role_id, name) values ($1, $2, 'Kids small group') returning id`, [CHURCH.riverbend, role]);
  const [{ id: ver }] = await q(`insert into pathway_versions (church_id, pathway_id, version, definition, status) values ($1, $2, 1, '{}', 'published') returning id`, [CHURCH.riverbend, path]);
  const [{ id: enr }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id) values ($1, '20000000-0000-4000-8000-000000000006', $2) returning id`, [CHURCH.riverbend, ver]);
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002"}', true)`);
  assert.equal((await q(`select id from enrollments where id = $1`, [enr])).length, 0, 'First Impressions leader sees a Next Gen enrollment');
  const r = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision) values ($1, $2, $3, 'ready')`, [CHURCH.riverbend, enr, PERSON.ben]);
  assert.equal(r.ok, false);
}));

test('an admin without a second factor can read their church but not change it', async () => {
  await as('dana', async (q) => {
    assert.ok((await q('select id from ministries')).length > 0);
    const r = await q.try(`insert into ministries (church_id, name) values ($1, 'Care')`, [CHURCH.riverbend]);
    assert.equal(r.ok, false);
    assert.equal(r.code, '42501');
    assert.equal((await q.try(`update churches set name = 'Changed' where id = $1`, [CHURCH.riverbend])).count, 0);
    assert.equal((await q('select id from audit_log')).length, 0, 'audit log is admin-only and needs the second factor');
    assert.equal((await q('select needs_second_factor() as n'))[0].n, true);
  }, { aal: 'aal1' });
  await as('dana', async (q) => {
    assert.equal((await q.try(`insert into ministries (church_id, name) values ($1, 'Care')`, [CHURCH.riverbend])).ok, true);
  }, { aal: 'aal2' });
});

test('volunteers, mentors and ministry leaders don’t need a second factor', async () => {
  for (const who of ['jordan', 'maria', 'ben']) {
    await as(who, async (q) => assert.equal((await q('select needs_second_factor() as n'))[0].n, false, who), { aal: 'aal1' });
  }
  await as('ben', async (q) => {
    const r = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision) values ($1, $2, $3, 'not_yet')`,
      [CHURCH.riverbend, ID.jordanEnrollment, PERSON.ben]);
    assert.equal(r.ok, true, r.error);
  }, { aal: 'aal1' });
});
