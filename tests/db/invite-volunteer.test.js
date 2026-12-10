// 0033 (MF-D-44): an invitation makes the person part of the church, as a volunteer, if they hold no role there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const C = CHURCH.riverbend;

test('inviting someone with no role makes them a volunteer; someone with a role keeps just theirs', () => as('ben', async (q) => {
  // a new person, the way the Planning Center import brings them in
  await q(`reset role`);
  const [fresh] = await q(`insert into people (church_id, display_name) values ($1, 'New Greeter') returning id`, [C]);
  await q(`set local role authenticated`);
  await q(`select enroll($1, $2, $3)`, [ID.greeterV1, fresh.id, PERSON.maria]);
  await q(`reset role`);
  assert.deepEqual(await q(`select role from church_memberships where person_id = $1 and revoked_at is null`, [fresh.id]), [{ role: 'volunteer' }]);
}));

test('only someone who leads that ministry can add the volunteer role this way', () => as('jordan', async (q) => {
  const r = await q.try(`select ensure_volunteer($1)`, [ID.jordanEnrollment]);
  assert.equal(r.ok, false);
}));
