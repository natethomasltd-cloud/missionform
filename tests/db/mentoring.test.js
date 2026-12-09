// MF-017: mentor and leader views. Notes reach only the people the church allows; readiness is a leader's
// conversation, refused while safeguarding is incomplete; the first Sunday waits for it; procedure updates are
// read and acknowledged by the people serving.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const U = { dana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002', maria: '00000000-0000-4000-8000-000000000003', jordan: '00000000-0000-4000-8000-000000000004', sam: '00000000-0000-4000-8000-000000000006' };
const SAM = '20000000-0000-4000-8000-000000000006';
const FI = ID.riverbendFI;
const who = (q, user, aal = 'aal2') => q(`select set_config('request.jwt.claims', '{"sub":"${user}","aal":"${aal}"}', true)`);
const asOwner = async (q) => { await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`); };
const asUser = async (q, user, aal) => { await q(`set local role authenticated`); await who(q, user, aal); };

// Ben invites Sam onto Greeter (seed version 1) with Maria as mentor; Sam says yes.
async function samOnGreeter(q) {
  await asUser(q, U.ben);
  const [{ id }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`, [CHURCH.riverbend, SAM, ID.greeterV1, PERSON.maria]);
  await asUser(q, U.sam, 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, id, SAM]);
  return id;
}
const note = (q, e, kind, body, by, suggests = false) => q.try(`insert into journey_notes (church_id, enrollment_id, kind, body, suggests_conversation, written_by) values ($1, $2, $3, $4, $5, $6)`, [CHURCH.riverbend, e, kind, body, suggests, by]);
const readable = async (q, e, kind) => (await q(`select body from journey_notes where enrollment_id = $1 and kind = $2`, [e, kind])).map((r) => r.body);

test('mentor feedback reaches whoever the church allows, and always its author', () => as('owner', async (q) => {
  const e = await samOnGreeter(q);
  await asUser(q, U.maria, 'aal1');
  assert.equal((await note(q, e, 'feedback', 'Calm at the door. Ready for a conversation with Ben.', PERSON.maria, true)).ok, true);
  await asUser(q, U.sam, 'aal1');
  assert.deepEqual(await readable(q, e, 'feedback'), ['Calm at the door. Ready for a conversation with Ben.'], 'by default the volunteer reads it');
  await asOwner(q);
  await q(`update churches set note_readers = array['mentor', 'ministry_leader', 'church_admin'] where id = $1`, [CHURCH.riverbend]);
  await asUser(q, U.sam, 'aal1');
  assert.deepEqual(await readable(q, e, 'feedback'), [], 'once the church says so, volunteers don’t');
  await asUser(q, U.maria, 'aal1');
  assert.equal((await readable(q, e, 'feedback')).length, 1, 'the author always reads their own');
  await asUser(q, U.jordan, 'aal1');
  assert.deepEqual(await readable(q, e, 'feedback'), [], 'another volunteer never does');
}));

test('a volunteer can’t write feedback about themselves; only leaders invite and encourage', () => as('owner', async (q) => {
  const e = await samOnGreeter(q);
  assert.equal((await note(q, e, 'feedback', 'I’m great', SAM)).ok, false);
  await asUser(q, U.maria, 'aal1');
  assert.equal((await note(q, e, 'encouragement', 'Proud of you', PERSON.maria)).ok, false, 'a mentor doesn’t send leader notes');
  await asUser(q, U.ben);
  assert.equal((await note(q, e, 'encouragement', 'Sam, thank you for saying yes.', PERSON.ben)).ok, true);
  await asUser(q, U.sam, 'aal1');
  assert.deepEqual(await readable(q, e, 'encouragement'), ['Sam, thank you for saying yes.']);
  await asUser(q, U.maria, 'aal1');
  assert.deepEqual(await readable(q, e, 'encouragement'), [], 'a note to the volunteer is between them and the leader');
}));

test('readiness is refused while safeguarding is incomplete, and a leader can never record a background check', () => as('owner', async (q) => {
  const e = await samOnGreeter(q);
  await asOwner(q);
  await q(`update ministries set safeguarding = true where id = $1`, [FI]);
  await asUser(q, U.ben);
  const bg = await q.try(`insert into safeguarding_records (church_id, person_id, item, status, source, recorded_by) values ($1, $2, 'background_check', 'complete', 'leader', $3)`, [CHURCH.riverbend, SAM, PERSON.ben]);
  assert.equal(bg.ok, false, 'background checks only come from Planning Center');
  for (const item of ['policy_signed', 'training']) await q(`insert into safeguarding_records (church_id, person_id, item, status, source, recorded_by) values ($1, $2, $3, 'complete', 'leader', $4)`, [CHURCH.riverbend, SAM, item, PERSON.ben]);
  const early = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'ready', 'Great conversation')`, [CHURCH.riverbend, e, PERSON.ben]);
  assert.equal(early.ok, false); assert.match(early.error, /safeguarding isn.t complete yet: background check/);
  // The Planning Center sync (MF-021) reports the check; it writes as the server, not as a person.
  await asOwner(q);
  await q(`insert into safeguarding_records (church_id, person_id, item, status, source) values ($1, $2, 'background_check', 'complete', 'planning_center')`, [CHURCH.riverbend, SAM]);
  await asUser(q, U.ben);
  const ok = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'ready', 'Great conversation')`, [CHURCH.riverbend, e, PERSON.ben]);
  assert.equal(ok.ok, true, ok.error);
}));

test('only a leader records the conversation; "not yet" is a decision too', () => as('owner', async (q) => {
  const e = await samOnGreeter(q);
  await asUser(q, U.maria, 'aal1');
  const byMentor = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision) values ($1, $2, $3, 'ready')`, [CHURCH.riverbend, e, PERSON.maria]);
  assert.equal(byMentor.ok, false);
  await asUser(q, U.ben);
  assert.equal((await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'not_yet', 'Shadow one more Sunday')`, [CHURCH.riverbend, e, PERSON.ben])).ok, true);
}));

test('the first Sunday waits for "ready", and "ready" marks the leader conversation done', () => as('owner', async (q) => {
  // A pathway with a leader conversation and a first Sunday: built on the seed Greeter pathway as a new version.
  await asOwner(q);
  const def = { stages: [{ key: 'serve', name: 'Serve', activities: [{ key: 'convo', kind: 'convo', title: 'Conversation with your leader' }, { key: 'first', kind: 'first', title: 'Your first Sunday' }] }] };
  const [{ v }] = await q(`insert into pathway_versions (church_id, pathway_id, version, definition, status, published_at) values ($1, $2, 9, $3, 'published', now()) returning id as v`, [CHURCH.riverbend, ID.greeterPathway, def]);
  await asUser(q, U.ben);
  const [{ id: e }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`, [CHURCH.riverbend, SAM, v, PERSON.maria]);
  await asUser(q, U.sam, 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, SAM]);
  await asUser(q, U.ben);
  const tooSoon = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'first', 'completed', $3)`, [CHURCH.riverbend, e, PERSON.ben]);
  assert.equal(tooSoon.ok, false);
  await q(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'ready', 'Ready')`, [CHURCH.riverbend, e, PERSON.ben]);
  const states = Object.fromEntries((await q(`select activity_key, state from pathway_progress($1) where source = 'pathway'`, [e])).map((r) => [r.activity_key, r.state]));
  assert.deepEqual(states, { convo: 'done', first: 'available' });
  await asUser(q, U.sam, 'aal1');
  const first = await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'first', 'completed', $3)`, [CHURCH.riverbend, e, SAM]);
  assert.equal(first.ok, true, first.error);
}));

test('procedure updates reach the people serving, who acknowledge them; leaders see who has', () => as('owner', async (q) => {
  await samOnGreeter(q);
  await asUser(q, U.ben);
  const [{ id }] = await q(`insert into procedure_updates (church_id, ministry_id, title, published_by) values ($1, $2, 'Side doors now staffed until 10 minutes after start', $3) returning id`, [CHURCH.riverbend, FI, PERSON.ben]);
  await asUser(q, U.sam, 'aal1');
  assert.equal((await q(`select count(*)::int n from procedure_updates where id = $1`, [id]))[0].n, 1);
  await q(`insert into update_acknowledgments (church_id, update_id, person_id) values ($1, $2, $3)`, [CHURCH.riverbend, id, SAM]);
  await asUser(q, U.jordan, 'aal1');   // on First Impressions too, via the seed, and has said yes
  assert.equal((await q(`select count(*)::int n from update_acknowledgments where update_id = $1`, [id]))[0].n, 0, 'volunteers see only their own acknowledgment');
  await asUser(q, U.ben);
  assert.deepEqual((await q(`select person_id from update_acknowledgments where update_id = $1`, [id])).map((r) => r.person_id), [SAM]);
  await asUser(q, U.sam, 'aal1');
  const pub = await q.try(`insert into procedure_updates (church_id, ministry_id, title, published_by) values ($1, $2, 'x', $3)`, [CHURCH.riverbend, FI, SAM]);
  assert.equal(pub.ok, false, 'volunteers don’t publish updates');
}));

test('the volunteer asks for a shadow Sunday; only their mentor or a leader confirms it', () => as('owner', async (q) => {
  const e = await samOnGreeter(q);
  const sunday = (await q(`select (current_date + (7 - extract(isodow from current_date))::int + 7)::text as d`))[0].d;   // a Sunday 1-2 weeks out
  const plan = (status, by) => q.try(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person) values ($1, $2, $3, $4, $5)`, [CHURCH.riverbend, e, sunday, status, by]);
  await asUser(q, U.sam, 'aal1');
  assert.equal((await q.try(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person) values ($1, $2, '2020-01-05', 'requested', $3)`, [CHURCH.riverbend, e, SAM])).ok, false, 'not a Sunday in the past');
  assert.equal((await plan('requested', SAM)).ok, true);
  assert.equal((await plan('confirmed', SAM)).ok, false, 'Sam can’t confirm his own');
  await asUser(q, U.jordan, 'aal1');
  assert.equal((await q(`select count(*)::int n from shadow_plans where enrollment_id = $1`, [e]))[0].n, 0, 'other volunteers see nothing');
  await asUser(q, U.maria, 'aal1');
  assert.equal((await plan('confirmed', PERSON.maria)).ok, true);
  const [last] = await q(`select status, sunday::text from shadow_plans where enrollment_id = $1 order by at desc limit 1`, [e]);
  assert.deepEqual(last, { status: 'confirmed', sunday });
}));

test('mentor load counts who each mentor walks with now, for leaders only', () => as('owner', async (q) => {
  const sign = async (sub, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, aal })]); };
  await sign('00000000-0000-4000-8000-000000000002');   // Ben, First Impressions leader
  const before = new Map((await q(`select * from mentor_load($1)`, [CHURCH.riverbend])).map((r) => [r.person_id, r.walking_with]));
  await q(`select enroll('51000000-0000-4000-8000-000000000001', $1, $2)`, ['20000000-0000-4000-8000-000000000006', PERSON.maria]);
  const after = new Map((await q(`select * from mentor_load($1)`, [CHURCH.riverbend])).map((r) => [r.person_id, r.walking_with]));
  assert.equal(after.get(PERSON.maria), (before.get(PERSON.maria) ?? 0) + 1);
  await sign('00000000-0000-4000-8000-000000000004', 'aal1');   // Jordan, a volunteer: nothing
  assert.deepEqual(await q(`select * from mentor_load($1)`, [CHURCH.riverbend]), []);
  await sign('00000000-0000-4000-8000-000000000005');   // Cedar Hill's admin: nothing of Riverbend
  assert.deepEqual(await q(`select * from mentor_load($1)`, [CHURCH.riverbend]), []);
}));
