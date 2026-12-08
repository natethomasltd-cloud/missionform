// MF-018: a church is set up without engineering and launches only through the checklist, which waits for the
// approvals the church must record. The logo is the church's own, readable only by its members.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH } from './helpers.js';

after(end);
const ELENA_P = '20000000-0000-4000-8000-000000000005';
const open = async (q) => (await q(`select item from launch_checklist($1) where not done order by pos`, [CHURCH.cedar])).map((r) => r.item);

test('launch is refused, naming what it waits on, until the checklist is complete', () => as('elena', async (q) => {
  const before = await open(q);
  assert.ok(before.includes('Every lesson approved') && before.includes('Mission'));
  const r = await q.try(`select launch_church($1)`, [CHURCH.cedar]);
  assert.equal(r.ok, false);
  assert.match(r.error, /launch is waiting on: .*Mission/);
  const direct = await q.try(`update churches set status = 'live' where id = $1`, [CHURCH.cedar]);
  assert.equal(direct.ok, false, 'status changes only through launch');
}));

test('an unapproved lesson on a published pathway blocks launch; approving it clears the way', () => as('owner', async (q) => {
  // Everything else done, as the setup screens would do it.
  await q(`update churches set mission = '{"mission":"Love God, love people."}' where id = $1`, [CHURCH.cedar]);
  await q(`insert into church_memberships (church_id, person_id, role, ministry_id) values ($1, $2, 'ministry_leader', '12000000-0000-4000-8000-000000000003')`, [CHURCH.cedar, ELENA_P]);
  const [{ rec }] = await q(`insert into knowledge_records (church_id, category, title) values ($1, 'culture', 'Who we are at Cedar Hill') returning id as rec`, [CHURCH.cedar]);
  await q(`insert into knowledge_approvers (church_id, category, person_id) select $1, 'culture', $2 where not exists (select 1 from knowledge_approvers where church_id = $1 and category = 'culture' and revoked_at is null)`, [CHURCH.cedar, ELENA_P]);
  const [{ rev }] = await q(`insert into knowledge_revisions (church_id, record_id, revision, body, status, origin) values ($1, $2, 1, '{"text":"We are a church that sings."}', 'draft', 'authored') returning id as rev`, [CHURCH.cedar, rec]);
  const [{ fp }] = await q(`insert into pathways (church_id, is_foundation, name) values ($1, true, 'Foundations') returning id as fp`, [CHURCH.cedar]);
  await q(`insert into pathway_versions (church_id, pathway_id, version, definition, knowledge_refs, status, published_at) values ($1, $2, 1, $3, $4, 'published', now())`,
    [CHURCH.cedar, fp, { stages: [{ key: 'belong', name: 'Belong', activities: [{ key: 'who', kind: 'lesson', title: 'Who we are', record: rec }] }] }, [rec]]);
  assert.deepEqual(await open(q), ['Every lesson approved']);
  await q(`update knowledge_revisions set status = 'in_review' where id = $1`, [rev]);
  await q(`update knowledge_revisions set status = 'approved', approved_by = $2, approved_at = now() where id = $1`, [rev, ELENA_P]);
  assert.deepEqual(await open(q), []);
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","aal":"aal1"}', true)`);
  assert.equal((await q.try(`select launch_church($1)`, [CHURCH.cedar])).ok, false, 'launch needs the second factor');
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","aal":"aal2"}', true)`);
  await q(`select launch_church($1)`, [CHURCH.cedar]);
  assert.equal((await q(`select status from churches where id = $1`, [CHURCH.cedar]))[0].status, 'live');
  const again = await q.try(`select launch_church($1)`, [CHURCH.cedar]);
  assert.equal(again.ok, false); assert.match(again.error, /isn.t in setup/);
}));

test('only the church admin uploads the logo; only raster images; other churches can’t read it', () => as('owner', async (q) => {
  const png = '\\x89504e470d0a1a0a';
  await q(`set local role authenticated`);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000006","aal":"aal1"}', true)`);   // Sam, a volunteer at Cedar Hill
  assert.equal((await q.try(`update church_logos set bytes = $2 where church_id = $1`, [CHURCH.cedar, png])).count ?? 0, 0);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","aal":"aal2"}', true)`);   // Elena, Cedar Hill admin
  const svg = await q.try(`update church_logos set mime = 'image/svg+xml' where church_id = $1`, [CHURCH.cedar]);
  assert.equal(svg.ok, false, 'SVG can carry script');
  assert.equal((await q.try(`update church_logos set bytes = $2, uploaded_by = $3 where church_id = $1`, [CHURCH.cedar, png, ELENA_P])).count, 1);
  await q(`select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","aal":"aal2"}', true)`);   // Dana, Riverbend
  assert.equal((await q(`select count(*)::int n from church_logos where church_id = $1`, [CHURCH.cedar]))[0].n, 0);
}));
