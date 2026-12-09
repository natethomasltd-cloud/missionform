// MF-023 (WS8 validation): whole stories, run against a fresh database in CI, each step as the person who does it
// in the app (same functions, same row-level security, same triggers). Planning Center scenarios join with MF-021.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const U = {
  dana: '00000000-0000-4000-8000-000000000001', ben: '00000000-0000-4000-8000-000000000002', maria: '00000000-0000-4000-8000-000000000003',
  jordan: '00000000-0000-4000-8000-000000000004', elena: '00000000-0000-4000-8000-000000000005', sam: '00000000-0000-4000-8000-000000000006',
};
const SAM = '20000000-0000-4000-8000-000000000006', ELENA = PERSON.elena, FI = ID.riverbendFI, GREETER = '14000000-0000-4000-8000-000000000001';
const tv = (name) => `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.name = '${name}' and v.version = 1)`;
const FOUNDATIONS = `(select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'church_wide')`;

// Act as a signed-in person for the next statements (as the app's withUser does), or as the server (seeding, sync).
const signIn = async (q, user, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, aal })]); };
const server = async (q) => { await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`); };
// A named approver approves every revision waiting in review for a church (as the knowledge page's Approve does).
const approveAll = async (q, user, church) => {
  await signIn(q, user);
  const open = await q(`select r.id from knowledge_revisions r join knowledge_records k on k.id = r.record_id
                          where r.church_id = $1 and r.status = 'in_review' and is_named_approver(k.church_id, k.category, k.ministry_id)`, [church]);
  for (const r of open) await q(`update knowledge_revisions set status = 'approved', approved_by = my_person_id(church_id) where id = $1`, [r.id]);
  return open.length;
};
const steps = async (q, e) => Object.fromEntries((await q(`select activity_key, state from pathway_progress($1)`, [e])).map((r) => [r.activity_key, r.state]));
const done = (q, e, key) => q(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by)
  select church_id, id, $2, 'completed', my_person_id(church_id) from enrollments where id = $1`, [e, key]);

// ── Scenario 1: a second church sets itself up and launches, without engineering, and never sees the first ──────
test('Cedar Hill configures and launches itself; Riverbend and Cedar Hill never see each other', () => as('owner', async (q) => {
  await signIn(q, U.elena);
  const c = CHURCH.cedar;
  await q(`update churches set branding = '{"primary":"#22573E","displayName":"Cedar Hill"}', mission = '{"mission":"Love God, love people."}' where id = $1`, [c]);
  const [{ id: ministry }] = await q(`insert into ministries (church_id, name, safeguarding) values ($1, 'Worship', false) returning id`, [c]);
  const [{ id: team }] = await q(`insert into teams (church_id, ministry_id, name) values ($1, $2, 'Vocal team') returning id`, [c, ministry]);
  const [{ id: role }] = await q(`insert into serving_roles (church_id, team_id, name) values ($1, $2, 'Vocalist') returning id`, [c, team]);
  await q(`insert into church_memberships (church_id, person_id, role, ministry_id) values ($1, $2, 'ministry_leader', $3)`, [c, ELENA, ministry]);
  for (const cat of ['belief', 'culture', 'operational']) {
    await q(`insert into knowledge_approvers (church_id, category, person_id) select $1, $2, $3 where not exists
             (select 1 from knowledge_approvers where church_id = $1 and category = $2 and ministry_id is null and revoked_at is null)`, [c, cat, ELENA]);
  }
  await q(`select adopt_template(${FOUNDATIONS}, $1)`, [c]);
  await q(`select adopt_template(${tv('worship_vocalist')}, $1, $2)`, [c, ministry]);
  assert.ok((await q(`select count(*)::int n from launch_checklist($1) where not done`, [c]))[0].n > 0);
  assert.equal((await q.try(`select launch_church($1)`, [c])).ok, false, 'launch waits for the checklist');

  assert.ok(await approveAll(q, U.elena, c) >= 10, 'every starter lesson approved by the named approver');
  const [{ f }] = await q(`select build_pathway_from_template($1, ${FOUNDATIONS}) as f`, [c]);
  await q(`select publish_pathway_version($1)`, [f]);
  const [{ v }] = await q(`select build_pathway_from_template($1, ${tv('worship_vocalist')}, $2) as v`, [c, role]);
  await q(`select publish_pathway_version($1)`, [v]);
  assert.deepEqual((await q(`select item from launch_checklist($1) where not done`, [c])).map((r) => r.item), []);
  await q(`select launch_church($1)`, [c]);
  assert.equal((await q(`select status from churches where id = $1`, [c]))[0].status, 'live');

  // Isolation across the whole story: neither admin sees the other church's new rows.
  const cedarTables = ['ministries', 'knowledge_records', 'pathways', 'pathway_versions', 'template_adoptions'];
  await signIn(q, U.dana);
  for (const t of cedarTables) assert.equal((await q(`select count(*)::int n from ${t} where church_id = $1`, [c]))[0].n, 0, `Riverbend sees Cedar Hill ${t}`);
  await signIn(q, U.elena);
  for (const t of cedarTables) assert.equal((await q(`select count(*)::int n from ${t} where church_id = $1`, [CHURCH.riverbend]))[0].n, 0, `Cedar Hill sees Riverbend ${t}`);
}));

// Riverbend's foundations and Greeter pathway from templates, approved and published, as the admin would.
async function riverbendReady(q) {
  await signIn(q, U.dana);
  await q(`select adopt_template(${FOUNDATIONS}, $1)`, [CHURCH.riverbend]);
  await q(`select adopt_template((select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'first_impressions'), $1, $2)`, [CHURCH.riverbend, FI]);
  await approveAll(q, U.dana, CHURCH.riverbend);   // belief and operations
  await approveAll(q, U.ben, CHURCH.riverbend);    // culture and operations for First Impressions
  await signIn(q, U.dana);
  const [{ f }] = await q(`select build_pathway_from_template($1, ${FOUNDATIONS}) as f`, [CHURCH.riverbend]);
  await q(`select publish_pathway_version($1)`, [f]);
  const [{ v }] = await q(`select build_pathway_from_template($1, (select v.id from template_versions v join templates t on t.id = v.template_id where t.church_id is null and t.family = 'first_impressions'), $2) as v`, [CHURCH.riverbend, GREETER]);
  await q(`select publish_pathway_version($1)`, [v]);
  return v;
}

// ── Scenario 2: one volunteer, invitation to first Sunday ─────────────────────────────────────────────────────────
test('Sam goes from invitation to first Sunday: lessons, mentor, shadow Sunday, safeguarding, a leader’s decision', () => as('owner', async (q) => {
  const version = await riverbendReady(q);
  await server(q); await q(`update ministries set safeguarding = true where id = $1`, [FI]);

  // Ben invites Sam by name, Maria as mentor.
  await signIn(q, U.ben);
  const [{ e }] = await q(`select enroll($1, $2, $3) as e`, [version, SAM, PERSON.maria]);
  await q(`insert into journey_notes (church_id, enrollment_id, kind, body, written_by) values ($1, $2, 'invitation', 'I noticed how you welcome people.', $3)`, [CHURCH.riverbend, e, PERSON.ben]);

  // Sam can't start before saying yes; then works through his foundations and role lessons.
  await signIn(q, U.sam, 'aal1');
  const all = await q(`select source, source_enrollment, activity_key, recorder, kind from pathway_progress($1) order by stage_pos, pos`, [e]);
  const roleLesson = all.find((s) => s.source === 'pathway' && s.recorder === 'self').activity_key;
  assert.match((await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, $3, 'completed', $4)`, [CHURCH.riverbend, e, roleLesson, SAM])).error, /say yes|isn.t available/);
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, SAM]);
  for (const s of all.filter((x) => ['lesson', 'welcome'].includes(x.kind))) {   // the lessons; the mentor stages come next
    const st = (await q(`select state from pathway_progress($1) where activity_key = $2`, [e, s.activity_key]))[0].state;
    if (st !== 'available') break;   // later stages wait for the mentor
    await done(q, s.source_enrollment, s.activity_key);
  }
  await q(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by) values ($1, $2, 'fi_greet', 'Learning names matters.', $3)`, [CHURCH.riverbend, e, SAM]);
  let s = await steps(q, e);
  assert.equal(s.fi_greet, 'done'); assert.equal(s.mentor, 'available');
  assert.equal((await q.try(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by) values ($1, $2, 'mentor', 'completed', $3)`, [CHURCH.riverbend, e, SAM])).ok, false, 'Sam can’t record his own mentor step');

  // Maria meets him; Sam asks for a shadow Sunday, Maria confirms, then records the shadow and suggests a conversation.
  await signIn(q, U.maria, 'aal1');
  await done(q, e, 'mentor');
  await signIn(q, U.sam, 'aal1');
  const [{ sunday }] = await q(`select (current_date + (7 - extract(isodow from current_date))::int + 7) as sunday`);
  await q(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person) values ($1, $2, $3, 'requested', $4)`, [CHURCH.riverbend, e, sunday, SAM]);
  await signIn(q, U.maria, 'aal1');
  await q(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person) values ($1, $2, $3, 'confirmed', $4)`, [CHURCH.riverbend, e, sunday, PERSON.maria]);
  await done(q, e, 'shadow');
  await signIn(q, U.sam, 'aal1'); await done(q, e, 'reflect');
  await signIn(q, U.maria, 'aal1');
  await q(`insert into journey_notes (church_id, enrollment_id, kind, body, suggests_conversation, written_by) values ($1, $2, 'feedback', 'Ready for a conversation.', true, $3)`, [CHURCH.riverbend, e, PERSON.maria]);

  // Ben can't confirm "ready" until safeguarding is complete; the background check only comes from Planning Center.
  await signIn(q, U.ben);
  for (const item of ['policy_signed', 'training']) await q(`insert into safeguarding_records (church_id, person_id, item, status, source, recorded_by) values ($1, $2, $3, 'complete', 'leader', $4)`, [CHURCH.riverbend, SAM, item, PERSON.ben]);
  const early = await q.try(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'ready', 'Great talk')`, [CHURCH.riverbend, e, PERSON.ben]);
  assert.match(early.error, /safeguarding isn.t complete yet: background check/);
  await server(q);
  await q(`insert into safeguarding_records (church_id, person_id, item, status, source) values ($1, $2, 'background_check', 'complete', 'planning_center')`, [CHURCH.riverbend, SAM]);
  await signIn(q, U.ben);
  await q(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note) values ($1, $2, $3, 'ready', 'Great talk')`, [CHURCH.riverbend, e, PERSON.ben]);

  // The conversation step marked itself done; Sam serves his first Sunday and says he might like to lead one day.
  await signIn(q, U.sam, 'aal1');
  s = await steps(q, e);
  assert.equal(s.convo, 'done'); assert.equal(s.first, 'available');
  await done(q, e, 'first'); await done(q, e, 'refresh'); await done(q, e, 'lead');
  s = await steps(q, e);
  assert.ok(Object.values(s).every((x) => x === 'done'), 'every step done');
  // Readiness is a named person's decision with a date, and nothing anywhere is a score.
  const [rc] = await q(`select confirmed_by, decision from readiness_confirmations where enrollment_id = $1 order by at desc limit 1`, [e]);
  assert.deepEqual(rc, { confirmed_by: PERSON.ben, decision: 'ready' });
  await server(q);
  const scored = await q(`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public' and column_name ~* '(score|rank|rating|percent)'`);
  assert.deepEqual(scored, []);
}));

// ── Scenario 3: a pathway changed without code; people move only when the admin decides ───────────────────────────
test('Dana changes the Greeter pathway in the studio; Sam keeps his progress and moves only when she moves everyone', () => as('owner', async (q) => {
  const v1 = await riverbendReady(q);
  await signIn(q, U.ben);
  const [{ e }] = await q(`select enroll($1, $2) as e`, [v1, SAM]);
  await signIn(q, U.sam, 'aal1');
  await q(`insert into enrollment_responses (church_id, enrollment_id, response, responded_by) values ($1, $2, 'accepted', $3)`, [CHURCH.riverbend, e, SAM]);
  const first = (await q(`select source_enrollment, activity_key from pathway_progress($1) where state = 'available' order by stage_pos, pos limit 1`, [e]))[0];
  await done(q, first.source_enrollment, first.activity_key);

  await signIn(q, U.dana);
  const [{ pathway }] = await q(`select pathway_id as pathway from pathway_versions where id = $1`, [v1]);
  const [{ d }] = await q(`select pathway_draft($1) as d`, [pathway]);
  const [{ definition }] = await q(`select definition from pathway_versions where id = $1`, [d]);
  const equip = definition.stages.find((x) => x.key === 'equip');
  equip.activities.push({ key: 'parking_lot', kind: 'lesson', title: 'Parking lot welcome' });
  equip.activities.reverse();
  await q(`select save_pathway_draft($1, $2)`, [d, definition]);
  await q(`select publish_pathway_version($1)`, [d]);

  await signIn(q, U.sam, 'aal1');
  assert.equal((await steps(q, e)).parking_lot, undefined, 'Sam stays on the version he started');
  await signIn(q, U.dana);
  assert.equal((await q(`select move_everyone($1, $2) as n`, [v1, d]))[0].n, 1);
  await signIn(q, U.sam, 'aal1');
  const s = await steps(q, e);
  assert.ok('parking_lot' in s, 'after the move he sees the new step');
  assert.equal(s[first.activity_key] ?? 'done', 'done', 'and what he did still counts');
  await server(q);
  assert.equal((await q(`select pathway_version_id from enrollments where id = $1`, [e]))[0].pathway_version_id, v1, 'the enrollment row never changed');
}));

// ── Scenario 4: a knowledge change reaches the people it affects ─────────────────────────────────────────────────
test('a document change shows its reach before approval, then reaches people who already learned it', () => as('owner', async (q) => {
  // Jordan finished "Welcome" on the seeded Greeter pathway, which teaches the welcome document.
  await signIn(q, U.ben);
  const impact = await q(`select pathway, people_on_it from knowledge_impact($1) where status = 'published'`, [ID.welcomeRecord]);
  assert.deepEqual(impact, [{ pathway: 'Greeter', people_on_it: 1 }]);
  await q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin, created_by) values ($1, $2, 2, '{"summary":"Greet at the curb and offer a seat."}', 'authored', $3)`, [CHURCH.riverbend, ID.welcomeRecord, PERSON.ben]);
  await q(`update knowledge_revisions set status = 'in_review' where record_id = $1 and revision = 2`, [ID.welcomeRecord]);
  await signIn(q, U.jordan, 'aal1');
  const before = (await q(`select body from current_knowledge where record_id = $1`, [ID.welcomeRecord]))[0].body;
  assert.ok(!JSON.stringify(before).includes('offer a seat'), 'volunteers see only approved words while it is in review');
  await signIn(q, U.ben);
  await q(`update knowledge_revisions set status = 'approved', approved_by = my_person_id(church_id) where record_id = $1 and revision = 2`, [ID.welcomeRecord]);
  const [{ u }] = await q(`insert into procedure_updates (church_id, ministry_id, title, published_by, record_id) values ($1, $2, 'Updated: How we welcome first-time guests', $3, $4) returning id as u`, [CHURCH.riverbend, FI, PERSON.ben, ID.welcomeRecord]);

  await signIn(q, U.jordan, 'aal1');
  const [{ updated }] = await q(`select (greatest(c.approved_at, c.effective_on::timestamptz) > g.done_at) as updated
     from pathway_progress($1) g join current_knowledge c on c.record_id = g.record_id where g.activity_key = 'welcome'`, [ID.jordanEnrollment]);
  assert.equal(updated, true, 'Jordan’s finished lesson is marked updated');
  assert.equal((await q(`select count(*)::int n from procedure_updates where id = $1`, [u]))[0].n, 1, 'and the update reaches him');
  await q(`insert into update_acknowledgments (church_id, update_id, person_id) values ($1, $2, $3)`, [CHURCH.riverbend, u, PERSON.jordan]);
  await signIn(q, U.ben);
  assert.equal((await q(`select count(*)::int n from update_acknowledgments where update_id = $1`, [u]))[0].n, 1, 'Ben sees Jordan read it');
}));
