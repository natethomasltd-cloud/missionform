// MF-010: the knowledge approval workflow, what volunteers see, effective dates, review dates and archiving.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);

const draft = (q, body = '{"text":"v2"}', extra = '') =>
  q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin${extra ? ', effective_on' : ''})
     values ($1, $2, 2, $3, 'authored'${extra ? `, '${extra}'` : ''}) returning id`, [CHURCH.riverbend, ID.welcomeRecord, body]);
const step = (q, id, status, extra = '') => q.try(`update knowledge_revisions set status = $2${extra} where id = $1`, [id, status]);

test('a revision goes draft → in review → approved, naming who submitted and who approved', () => as('ben', async (q) => {
  const [{ id }] = await draft(q);
  assert.equal((await step(q, id, 'in_review')).ok, true);
  assert.equal((await step(q, id, 'approved', `, approved_by = '${PERSON.ben}'`)).ok, true);
  const [r] = await q(`select status, submitted_by, approved_by, approved_at is not null as stamped, effective_on from knowledge_revisions where id = $1`, [id]);
  assert.deepEqual([r.status, r.submitted_by, r.approved_by, r.stamped], ['approved', PERSON.ben, PERSON.ben, true]);
  assert.ok(r.effective_on, 'effective date defaults to the approval day');
}));

test('a draft can’t skip review, and a new revision can’t start approved', () => as('ben', async (q) => {
  const [{ id }] = await draft(q);
  const skip = await step(q, id, 'approved', `, approved_by = '${PERSON.ben}'`);
  assert.equal(skip.ok, false);
  assert.match(skip.error, /can't go from draft to approved/);
  await q(`delete from knowledge_revisions where id = $1`, [id]).catch(() => {});
}));

test('signed-in people can’t insert an approved revision', () => as('ben', async (q) => {
  const r = await q.try(`insert into knowledge_revisions (church_id, record_id, revision, body, origin, status, approved_by, approved_at)
    values ($1, $2, 2, '{}', 'authored', 'approved', $3, now())`, [CHURCH.riverbend, ID.welcomeRecord, PERSON.ben]);
  assert.equal(r.ok, false);
  assert.match(r.error, /starts as a draft/);
}));

test('words change only while a revision is a draft', () => as('ben', async (q) => {
  const [{ id }] = await draft(q);
  assert.equal((await q.try(`update knowledge_revisions set body = '{"text":"fixed typo"}' where id = $1`, [id])).ok, true);
  await step(q, id, 'in_review');
  const r = await q.try(`update knowledge_revisions set body = '{"text":"sneaky"}' where id = $1`, [id]);
  assert.equal(r.ok, false);
  assert.match(r.error, /only a draft can be edited/);
  assert.equal((await step(q, id, 'draft')).ok, true, 'withdrawn to draft');
  assert.equal((await q.try(`update knowledge_revisions set body = '{"text":"now ok"}' where id = $1`, [id])).ok, true);
}));

test('a rejection names who rejected it and why, and is final', () => as('ben', async (q) => {
  const [{ id }] = await draft(q);
  await step(q, id, 'in_review');
  assert.equal((await step(q, id, 'rejected', `, decision_note = 'Check the parking section with facilities'`)).ok, true);
  const [r] = await q(`select rejected_by, decision_note from knowledge_revisions where id = $1`, [id]);
  assert.equal(r.rejected_by, PERSON.ben);
  assert.equal((await step(q, id, 'approved', `, approved_by = '${PERSON.ben}'`)).ok, false);
  assert.equal((await q.try(`update knowledge_revisions set decision_note = 'changed' where id = $1`, [id])).ok, false);
}));

test('only one revision of a record can be open at a time', () => as('ben', async (q) => {
  await draft(q);
  const second = await q.try(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 3, '{}', 'authored')`,
    [CHURCH.riverbend, ID.welcomeRecord]);
  assert.equal(second.ok, false);
  assert.equal(second.code, '23505');
}));

test('volunteers see the revision in effect; a future-dated approval waits for its date', async () => {
  let id;
  await as('ben', async (q) => {
    [{ id }] = await draft(q, '{"text":"v2 starts next month"}', '2099-01-01');
    await step(q, id, 'in_review');
    await step(q, id, 'approved', `, approved_by = '${PERSON.ben}'`);
    // Still inside Ben's transaction: switch to Jordan to read as a volunteer.
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal1"}', true)`);
    const current = await q(`select revision from current_knowledge where record_id = $1`, [ID.welcomeRecord]);
    assert.deepEqual(current.map((c) => c.revision), [1], 'revision 1 stays in effect until 2099');
    const history = await q(`select revision, status from knowledge_revisions where record_id = $1 order by revision`, [ID.welcomeRecord]);
    assert.deepEqual(history.map((h) => h.status), ['superseded', 'approved'], 'volunteers can read the history');
  });
});

test('volunteers never see drafts, reviews or rejections', () => as('ben', async (q) => {
  const [{ id }] = await draft(q);
  await step(q, id, 'in_review');
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal1"}', true)`);
  const seen = await q(`select status from knowledge_revisions where record_id = $1`, [ID.welcomeRecord]);
  assert.deepEqual(seen.map((s) => s.status), ['approved']);
}));

test('approving restarts the review clock from the effective date', () => as('ben', async (q) => {
  const [{ id }] = await draft(q, '{"text":"v2"}', '2027-02-01');
  await step(q, id, 'in_review');
  await step(q, id, 'approved', `, approved_by = '${PERSON.ben}'`);
  const [r] = await q(`select next_review_on::text as d from knowledge_records where id = $1`, [ID.welcomeRecord]);
  assert.equal(r.d, '2028-02-01');
}));

test('records due for review within two weeks are listed for editors', () => as('ben', async (q) => {
  await q(`update knowledge_records set next_review_on = current_date + 3 where id = $1`, [ID.welcomeRecord]);
  const due = await q(`select record_id from knowledge_due_for_review`);
  assert.deepEqual(due.map((d) => d.record_id), [ID.welcomeRecord]);
}));

test('an archived record disappears for volunteers but stays for editors, with its history', async () => {
  await as('dana', async (q) => {
    await q(`update knowledge_records set archived_at = now() where id = $1`, [ID.welcomeRecord]);
    assert.equal((await q(`select id from knowledge_records where id = $1`, [ID.welcomeRecord])).length, 1, 'editor still sees it');
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","aal":"aal1"}', true)`);
    assert.equal((await q(`select id from knowledge_records where id = $1`, [ID.welcomeRecord])).length, 0);
    assert.equal((await q(`select record_id from current_knowledge where record_id = $1`, [ID.welcomeRecord])).length, 0);
  });
});

test('a ministry leader can’t edit another ministry’s knowledge; a church admin can', async () => {
  await as('owner', async (q) => {
    const nextGen = '12000000-0000-4000-8000-000000000002';
    const [{ id }] = await q(`insert into knowledge_records (church_id, ministry_id, category, title) values ($1, $2, 'safeguarding', 'Check-in and pickup') returning id`,
      [CHURCH.riverbend, nextGen]);
    await q(`set local role authenticated`);
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","aal":"aal1"}', true)`);
    const ben = await q.try(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 1, '{}', 'authored')`, [CHURCH.riverbend, id]);
    assert.equal(ben.ok, false, 'First Impressions leader wrote Next Gen safeguarding knowledge');
    await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true)`);
    const dana = await q.try(`insert into knowledge_revisions (church_id, record_id, revision, body, origin) values ($1, $2, 1, '{}', 'authored')`, [CHURCH.riverbend, id]);
    assert.equal(dana.ok, true, dana.error);
  });
});
