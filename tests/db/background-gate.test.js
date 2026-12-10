// 0032 (MF-D-43): important links, and the two background check gates for ministries that work with children.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON, USERS } from './helpers.js';

after(end);
const C = CHURCH.riverbend;
const SAM = '20000000-0000-4000-8000-000000000006';
const sign = async (q, who, aal = 'aal2') => {
  await q(`reset role`);
  if (who === 'owner') { await q(`select set_config('request.jwt.claims', '', true)`); return; }
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS[who], role: 'authenticated', aal })]);
};
const step = (q, e) => q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'welcome', 'completed', $3)`, [C, e, SAM]);
const sunday = async (q) => (await q(`select (current_date + (7 - extract(isodow from current_date))::int + 7)::text as d`))[0].d;

// First Impressions works with children here; Sam is invited to Greeter and says yes.
async function setup(q, { link = true } = {}) {
  await q(`update ministries set safeguarding = true where id = $1`, [ID.riverbendFI]);
  await sign(q, 'dana');
  if (link) await q(`insert into church_links (church_id, kind, label, url, note, approved_by) values ($1, 'background_check', 'Background check',
    'https://example.com/check', 'We ask everyone who serves with children.', $2)`, [C, PERSON.dana]);
  await sign(q, 'ben');
  const [{ id }] = await q(`insert into enrollments (church_id, person_id, pathway_version_id, mentor_person_id) values ($1, $2, $3, $4) returning id`, [C, SAM, ID.greeterV1, PERSON.maria]);
  await sign(q, 'sam', 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [C, id, SAM]);
  return id;
}

test('gate 1: no step until the person says they filled it out', () => as('owner', async (q) => {
  const e = await setup(q);
  assert.equal((await q(`select my_background_check($1) as s`, [C]))[0].s, 'needed');
  const blocked = await step(q, e);
  assert.equal(blocked.ok, false); assert.match(blocked.error, /fill out the background check/);
  await q(`insert into background_check_submissions (church_id, person_id) values ($1, $2)`, [C, SAM]);
  assert.equal((await q(`select my_background_check($1) as s`, [C]))[0].s, 'submitted', 'their word, not a clearance');
  assert.equal((await step(q, e)).ok, true);
}));

test('gate 2: no shadow Sunday until Planning Center says it cleared', () => as('owner', async (q) => {
  const e = await setup(q);
  await q(`insert into background_check_submissions (church_id, person_id) values ($1, $2)`, [C, SAM]);
  const d = await sunday(q);
  const ask = () => q.try(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person) values ($1, $2, $3, 'requested', $4)`, [C, e, d, SAM]);
  const r = await ask();
  assert.equal(r.ok, false); assert.match(r.error, /hasn’t cleared yet/);
  await sign(q, 'owner');
  await q(`set session_replication_role = replica`);       // stand in for the Planning Center sync's record
  await q(`insert into safeguarding_records (church_id, person_id, item, status, source) values ($1, $2, 'background_check', 'complete', 'planning_center')`, [C, SAM]);
  await q(`set session_replication_role = origin`);
  await sign(q, 'sam', 'aal1');
  assert.equal((await q(`select my_background_check($1) as s`, [C]))[0].s, 'cleared');
  assert.equal((await ask()).ok, true);
}));

test('no gate when the church hasn’t set a background check link, or the ministry doesn’t work with children', () => as('owner', async (q) => {
  const e = await setup(q, { link: false });
  assert.equal((await step(q, e)).ok, true);
}));

test('links: admins add and remove them; members read current ones; a volunteer can’t add one or speak for someone else', () => as('owner', async (q) => {
  await setup(q);
  await sign(q, 'sam', 'aal1');
  assert.deepEqual((await q(`select label from church_links where church_id = $1`, [C])).map((r) => r.label), ['Background check']);
  assert.equal((await q.try(`insert into church_links (church_id, kind, label, url, approved_by) values ($1, 'other', 'x', 'https://example.com', $2)`, [C, SAM])).ok, false);
  assert.equal((await q.try(`insert into background_check_submissions (church_id, person_id) values ($1, $2)`, [C, PERSON.jordan])).ok, false, 'only for yourself');
  await sign(q, 'dana');
  assert.equal((await q.try(`insert into church_links (church_id, kind, label, url, approved_by) values ($1, 'other', 'x', 'http://example.com', $2)`, [C, PERSON.dana])).ok, false, 'https only');
  assert.equal((await q.try(`insert into church_links (church_id, kind, label, url, approved_by) values ($1, 'background_check', 'Second', 'https://example.com/2', $2)`, [C, PERSON.dana])).ok, false, 'one background check link at a time');
  await q(`update church_links set removed_at = now() where church_id = $1`, [C]);
  await sign(q, 'sam', 'aal1');
  assert.equal((await q(`select count(*)::int n from church_links where church_id = $1`, [C]))[0].n, 0);
  await sign(q, 'elena');
  assert.equal((await q.try(`select my_background_check($1)`, [C])).ok, true);
  assert.equal((await q(`select my_background_check($1) as s`, [C]))[0].s, null, 'another church learns nothing');
}));
