// MF-016: the volunteer's journey. A leader's enrollment is an invitation until the person answers it; only they
// answer, and only they write their reflections. Nothing about the practice situations is stored or scored.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const U = { jordan: '00000000-0000-4000-8000-000000000004', ben: '00000000-0000-4000-8000-000000000002', maria: '00000000-0000-4000-8000-000000000003' };
const SAM = '20000000-0000-4000-8000-000000000006', SAM_USER = '00000000-0000-4000-8000-000000000006';
const who = (q, user, aal = 'aal1') => q(`select set_config('request.jwt.claims', '{"sub":"${user}","aal":"${aal}"}', true)`);

// Ben (Greeter's ministry leader) invites Sam onto the seeded Greeter version.
async function invited(q) {
  await q(`set local role authenticated`); await who(q, U.ben, 'aal2');
  const [{ id }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`,
    [CHURCH.riverbend, SAM, ID.greeterV1, PERSON.maria]);
  return id;
}

test('an invitation stays open until the person answers it, and only they can', () => as('owner', async (q) => {
  const e = await invited(q);
  assert.equal((await q(`select enrollment_answer($1) as a`, [e]))[0].a, null);
  const byBen = await q.try(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, PERSON.ben]);
  assert.equal(byBen.ok, false, 'a leader cannot say yes for someone');
  await who(q, SAM_USER);
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, SAM]);
  assert.equal((await q(`select enrollment_answer($1) as a`, [e]))[0].a, 'accepted');
}));

test('nobody moves forward on a pathway they haven’t said yes to', () => as('owner', async (q) => {
  const e = await invited(q);
  await who(q, SAM_USER);
  const before = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'completed', $3)`, [CHURCH.riverbend, e, SAM]);
  assert.equal(before.ok, false); assert.match(before.error, /say yes/);
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, SAM]);
  const after = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'completed', $3)`, [CHURCH.riverbend, e, SAM]);
  assert.equal(after.ok, true, after.error);
}));

test('stepping back is an answer too, and is kept', () => as('owner', async (q) => {
  const e = await invited(q);
  await who(q, SAM_USER);
  for (const r of ['accepted', 'stepped_back']) await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, $3, $4)`, [CHURCH.riverbend, e, r, SAM]);
  assert.equal((await q(`select enrollment_answer($1) as a`, [e]))[0].a, 'stepped_back');
  assert.equal((await q(`select count(*)::int n from enrollment_responses where enrollment_id = $1`, [e]))[0].n, 2);
  const edit = await q.try(`update enrollment_responses set response = 'accepted' where enrollment_id = $1`, [e]);
  assert.ok(!edit.ok || edit.count === 0, 'answers are never edited');
}));

test('reflections are the person’s own; their mentor and leader can read them', () => as('owner', async (q) => {
  const e = await invited(q);
  await who(q, U.maria);
  const byMentor = await q.try(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by) values ($1, $2, 'welcome', 'Words', $3)`, [CHURCH.riverbend, e, PERSON.maria]);
  assert.equal(byMentor.ok, false, 'a mentor cannot write a volunteer’s reflection');
  await who(q, SAM_USER);
  await q(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by) values ($1, $2, 'welcome', 'I felt welcome.', $3)`, [CHURCH.riverbend, e, SAM]);
  for (const reader of [U.maria, U.ben]) {
    await who(q, reader, 'aal2');
    const rows = await q(`select body from reflections where enrollment_id = $1`, [e]);
    assert.deepEqual(rows.map((r) => r.body), ['I felt welcome.']);
  }
  await who(q, U.jordan);
  assert.equal((await q(`select count(*)::int n from reflections where enrollment_id = $1`, [e]))[0].n, 0, 'another volunteer sees nothing');
}));
