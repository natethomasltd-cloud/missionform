// F-07: named approvers per category. Only someone the church has named for that kind of document approves it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);

const FI = '12000000-0000-4000-8000-000000000001', NEXT_GEN = '12000000-0000-4000-8000-000000000002';
const claims = (sub, aal = 'aal2') => `select set_config('request.jwt.claims', '{"sub":"${sub}","aal":"${aal}"}', true)`;
const USER = { dana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002', maria: '00000000-0000-4000-8000-000000000003' };

// As the owner: a record of the given kind with one revision already in review. Then switch to authenticated.
async function inReview(q, category, ministry) {
  const [{ id: rec }] = await q(`insert into knowledge_records (church_id, ministry_id, category, title) values ($1, $2, $3, 'Test') returning id`, [CHURCH.riverbend, ministry, category]);
  const [{ id: rev }] = await q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 1, '{"text":"x"}', 'authored') returning id`, [CHURCH.riverbend, rec]);
  await q(`update knowledge_revisions set status = 'in_review' where id = $1`, [rev]);
  await q(`set local role authenticated`);
  return rev;
}
// ok = the revision really became approved (an error, or a row the person can't even see, both leave it unchanged).
const approve = async (q, rev, person) => {
  const r = await q.try(`update knowledge_revisions set status = 'approved', approved_by = $2 where id = $1`, [rev, person]);
  return { ...r, ok: r.ok && r.count === 1 };
};

test('a named approver approves a document of their kind, in their name', () => as('owner', async (q) => {
  const rev = await inReview(q, 'culture', FI);
  await q(claims(USER.ben, 'aal1'));
  const r = await approve(q, rev, PERSON.ben);
  assert.equal(r.ok, true, r.error);
}));

test('an editor who isn’t named for that kind can’t approve it, even a church admin', () => as('owner', async (q) => {
  const rev = await inReview(q, 'culture', FI);
  await q(claims(USER.dana));
  const r = await approve(q, rev, PERSON.dana);
  assert.equal(r.ok, false);
  assert.match(r.error, /only a named approver for culture/);
}));

test('an approver named for one ministry can’t approve the same kind in another', () => as('owner', async (q) => {
  const rev = await inReview(q, 'operational', NEXT_GEN);
  await q(claims(USER.ben, 'aal1'));
  const r = await approve(q, rev, PERSON.ben);
  assert.equal(r.ok, false);
}));

test('a church-wide approver covers every ministry for their kind', () => as('owner', async (q) => {
  const rev = await inReview(q, 'safeguarding', NEXT_GEN);
  await q(claims(USER.dana));
  assert.equal((await approve(q, rev, PERSON.dana)).ok, true);
}));

test('a named approver who doesn’t edit knowledge can still read and decide what is in review', () => as('owner', async (q) => {
  const rev = await inReview(q, 'reference', FI);
  await q(claims(USER.maria, 'aal1'));
  assert.equal((await q(`select id from knowledge_revisions where id = $1`, [rev])).length, 1, 'Maria can read it');
  const r = await approve(q, rev, PERSON.maria);
  assert.equal(r.ok, true, r.error);
  const edit = await q.try(`insert into knowledge_revisions (church_id, record_id, revision, body, origin)
    select church_id, record_id, 2, '{}', 'authored' from knowledge_revisions where id = $1`, [rev]);
  assert.equal(edit.ok, false, 'approving doesn’t make Maria an editor');
}));

test('with nobody named for a kind, nothing of that kind can be approved', () => as('owner', async (q) => {
  await q(`update knowledge_approvers set revoked_at = now() where church_id = $1 and category = 'emergency'`, [CHURCH.riverbend]);
  const rev = await inReview(q, 'emergency', null);
  await q(claims(USER.dana));
  assert.equal((await approve(q, rev, PERSON.dana)).ok, false);
}));

test('a revoked approver can no longer approve', () => as('owner', async (q) => {
  await q(`update knowledge_approvers set revoked_at = now() where person_id = $1 and category = 'culture'`, [PERSON.ben]);
  const rev = await inReview(q, 'culture', FI);
  await q(claims(USER.ben, 'aal1'));
  assert.equal((await approve(q, rev, PERSON.ben)).ok, false);
}));

test('only church admins with the second factor name or revoke approvers', async () => {
  await as('ben', async (q) => {
    const r = await q.try(`insert into knowledge_approvers (church_id, category, person_id) values ($1, 'belief', $2)`, [CHURCH.riverbend, PERSON.ben]);
    assert.equal(r.ok, false, 'a ministry leader named himself');
  }, { aal: 'aal1' });
  await as('dana', async (q) => {
    const r = await q.try(`insert into knowledge_approvers (church_id, category, person_id) values ($1, 'belief', $2)`, [CHURCH.riverbend, PERSON.ben]);
    assert.equal(r.ok, false, 'an admin without the second factor named an approver');
  }, { aal: 'aal1' });
  await as('dana', async (q) => {
    const r = await q.try(`insert into knowledge_approvers (church_id, category, person_id, granted_by) values ($1, 'reference', $2, $3)`, [CHURCH.riverbend, PERSON.ben, PERSON.dana]);
    assert.equal(r.ok, true, r.error);
  });
});

test('everyone in the church can see who approves what', () => as('jordan', async (q) => {
  const rows = await q(`select category from knowledge_approvers where church_id = $1 and revoked_at is null`, [CHURCH.riverbend]);
  assert.ok(rows.length >= 7);
}, { aal: 'aal1' }));

test('sending back is the approver’s decision; the author can still withdraw to draft', () => as('owner', async (q) => {
  const rev = await inReview(q, 'culture', FI);
  await q(claims(USER.dana));   // admin and editor, but not named for culture
  const back = await q.try(`update knowledge_revisions set status = 'rejected', decision_note = 'no' where id = $1`, [rev]);
  assert.equal(back.ok, false);
  assert.match(back.error, /only a named approver for culture can send back/);
  const withdraw = await q.try(`update knowledge_revisions set status = 'draft' where id = $1`, [rev]);
  assert.equal(withdraw.ok && withdraw.count === 1, true, withdraw.error);
}));
