// OVERWATCH review 001: a suspended church is read-only; a terminated church is out of reach. Every church table
// carries the read-only guard, including tables added later.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const sign = async (q, sub, aal = 'aal2') => { await q(`set local role authenticated`); await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, aal })]); };
const owner = async (q) => { await q(`reset role`); await q(`select set_config('request.jwt.claims', '', true)`); };

test('every table that belongs to a church refuses signed-in writes while the church is suspended', () => as('owner', async (q) => {
  const missing = await q(`select c.table_name from information_schema.columns c join information_schema.tables t on t.table_name = c.table_name and t.table_schema = c.table_schema and t.table_type = 'BASE TABLE'
                            where c.table_schema = 'public' and c.column_name = 'church_id' and c.table_name <> 'audit_log'
                              and not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || c.table_name)::regclass and g.tgname = c.table_name || '_suspended')`);
  assert.deepEqual(missing, [], 'add refuse_when_suspended() to new church tables');
}));

test('a suspended church can still be read, but nobody signed in can change anything', () => as('owner', async (q) => {
  await owner(q); await q(`update churches set status = 'suspended' where id = $1`, [CHURCH.riverbend]);
  await sign(q, '00000000-0000-4000-8000-000000000001');   // Dana, admin with the second factor
  assert.ok((await q(`select count(*)::int n from knowledge_records`))[0].n > 0, 'still readable (and exportable)');
  for (const [what, sql, params] of [
    ['add a ministry', `insert into ministries (church_id, name) values ($1, 'New')`, [CHURCH.riverbend]],
    ['rename the church', `update churches set name = 'Renamed' where id = $1`, [CHURCH.riverbend]],
    ['edit a document', `update knowledge_records set title = 'Changed' where id = $1`, [ID.welcomeRecord]],
  ]) {
    const r = await q.try(sql, params);
    assert.equal(r.ok, false, `${what} while suspended`); assert.match(r.error, /suspended/);
  }
  await sign(q, '00000000-0000-4000-8000-000000000004', 'aal1');   // Jordan, a volunteer
  const r = await q.try(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by) values ($1, $2, 'welcome', 'x', $3)`, [CHURCH.riverbend, ID.jordanEnrollment, PERSON.jordan]);
  assert.equal(r.ok, false); assert.match(r.error, /suspended/);
  await sign(q, '00000000-0000-4000-8000-000000000005');   // Cedar Hill is unaffected
  assert.equal((await q.try(`insert into ministries (church_id, name) values ($1, 'Still fine')`, [CHURCH.cedar])).ok, true);
}));

test('restoring a suspended church brings writing back; a terminated church is out of reach', () => as('owner', async (q) => {
  await owner(q); await q(`update churches set status = 'suspended' where id = $1`, [CHURCH.riverbend]);
  await q(`update churches set status = 'live' where id = $1`, [CHURCH.riverbend]);
  await sign(q, '00000000-0000-4000-8000-000000000001');
  assert.equal((await q.try(`insert into ministries (church_id, name) values ($1, 'Back')`, [CHURCH.riverbend])).ok, true);
  await owner(q); await q(`update churches set status = 'terminated' where id = $1`, [CHURCH.riverbend]);
  await sign(q, '00000000-0000-4000-8000-000000000001');
  assert.equal((await q(`select count(*)::int n from churches where id = $1`, [CHURCH.riverbend]))[0].n, 0);
  assert.equal((await q(`select count(*)::int n from knowledge_records where church_id = $1`, [CHURCH.riverbend]))[0].n, 0);
}));

test('nobody signed in can change a church’s status, even its own admin', () => as('dana', async (q) => {
  const r = await q.try(`update churches set status = 'live' where id = $1`, [CHURCH.riverbend]);
  assert.equal(r.ok, false);
}));
