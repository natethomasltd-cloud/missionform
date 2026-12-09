// 0022: one open journey per person per serving role; closed journeys are kept but never shown.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const GREETER_V1 = '51000000-0000-4000-8000-000000000001';
const sign = async (q, sub, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, aal })]); };

test('inviting someone to a role they are already on is refused, on any version of its pathway', () => as('owner', async (q) => {
  await sign(q, '00000000-0000-4000-8000-000000000002');   // Ben
  const again = await q.try(`select enroll($1, $2)`, [GREETER_V1, PERSON.jordan]);
  assert.equal(again.ok, false); assert.equal(again.code, '23505'); assert.match(again.error, /already on a pathway for this role/);
  await sign(q, '00000000-0000-4000-8000-000000000001');   // Dana publishes version 2
  const [{ d }] = await q(`select pathway_draft('50000000-0000-4000-8000-000000000001') as d`);
  await q(`select publish_pathway_version($1)`, [d]);
  await sign(q, '00000000-0000-4000-8000-000000000002');
  assert.equal((await q.try(`select enroll($1, $2)`, [d, PERSON.jordan])).code, '23505', 'a newer version is the same role');
  assert.equal((await q.try(`select enroll($1, $2)`, [GREETER_V1, '20000000-0000-4000-8000-000000000006'])).ok, true, 'someone new is fine');
}));

test('a closed journey stays in history but nobody signed in sees it', () => as('owner', async (q) => {
  await q(`update enrollments set closed_at = now(), closed_reason = 'duplicate' where id = $1`, [ID.jordanEnrollment]);
  for (const who of ['00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001']) {
    await sign(q, who, who.endsWith('4') ? 'aal1' : 'aal2');
    assert.equal((await q(`select count(*)::int n from enrollments where id = $1`, [ID.jordanEnrollment]))[0].n, 0);
  }
  await q(`reset role`);
  assert.equal((await q(`select count(*)::int n from activity_events where enrollment_id = $1`, [ID.jordanEnrollment]))[0].n > 0, true, 'what was done is kept');
  await sign(q, '00000000-0000-4000-8000-000000000002');
  assert.equal((await q.try(`select enroll($1, $2)`, [GREETER_V1, PERSON.jordan])).ok, true, 'once closed, the role is free again');
}));

test('nobody signed in can close or reopen a journey', () => as('dana', async (q) => {
  const r = await q.try(`update enrollments set closed_at = now(), closed_reason = 'duplicate' where id = $1`, [ID.jordanEnrollment]);
  assert.equal(r.ok, false);
}));
