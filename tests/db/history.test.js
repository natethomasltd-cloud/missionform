// MF-005: every change is audited with its actor and church; nothing user-facing is hard-deleted; the audit log is
// append-only. Erasing a whole church on termination (MF-035) is the one way rows leave, and it has to say so.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID, PERSON } from './helpers.js';

after(end);
const DANA = '00000000-0000-4000-8000-000000000001';
const lastAudit = (q, table, row) => q(`select actor, church_id, action from audit_log where table_name = $1 and row_id = $2 order by id desc limit 1`, [table, row]);

test('every tenant table is audited (add the trigger when you add a table)', () => as('owner', async (q) => {
  const missing = await q(`
    select c.table_name from information_schema.columns c
    join information_schema.tables t on t.table_name = c.table_name and t.table_schema = 'public' and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'church_id' and c.table_name <> 'audit_log'
      and not exists (select 1 from information_schema.triggers g where g.event_object_table = c.table_name and g.action_statement like '%write_audit%')`);
  assert.deepEqual(missing.map((r) => r.table_name), []);
}));

test('inserts and updates are audited with the signed-in person and their church', () => as('dana', async (q) => {
  const [m] = await q(`insert into ministries (church_id, name) values ($1, 'Hospitality') returning id`, [CHURCH.riverbend]);
  assert.deepEqual(await lastAudit(q, 'ministries', m.id), [{ actor: DANA, church_id: CHURCH.riverbend, action: 'insert' }]);
  await q(`update ministries set name = 'Hospitality team' where id = $1`, [m.id]);
  assert.equal((await lastAudit(q, 'ministries', m.id))[0].action, 'update');
}));

test('archiving and restoring are recorded as such', () => as('dana', async (q) => {
  await q(`update ministries set archived_at = now() where id = $1`, [ID.riverbendFI]);
  assert.deepEqual(await lastAudit(q, 'ministries', ID.riverbendFI), [{ actor: DANA, church_id: CHURCH.riverbend, action: 'archive' }]);
  await q(`update ministries set archived_at = null where id = $1`, [ID.riverbendFI]);
  assert.equal((await lastAudit(q, 'ministries', ID.riverbendFI))[0].action, 'restore');
}));

test('changing the church itself is audited', () => as('dana', async (q) => {
  await q(`update churches set name = name || '' where id = $1`, [CHURCH.riverbend]);
  assert.deepEqual(await lastAudit(q, 'churches', CHURCH.riverbend), [{ actor: DANA, church_id: CHURCH.riverbend, action: 'update' }]);
}));

test('a church admin cannot hard-delete people or structure in their own church', () => as('dana', async (q) => {
  for (const [table, id] of [['people', PERSON.jordan], ['ministries', ID.riverbendFI], ['campuses', ID.riverbendCampus]]) {
    const r = await q.try(`delete from ${table} where id = $1`, [id]);
    assert.equal(r.ok, false, `${table} delete must be refused`);
    assert.equal(r.code, '42501');
  }
}));

test('even a privileged connection cannot delete history', () => as('owner', async (q) => {
  for (const [table, where] of [['knowledge_records', `id = '${ID.welcomeRecord}'`], ['pathway_versions', `id = '${ID.greeterV1}'`],
    ['enrollments', `id = '${ID.jordanEnrollment}'`], ['activity_events', `enrollment_id = '${ID.jordanEnrollment}'`], ['audit_log', 'true']]) {
    const r = await q.try(`delete from ${table} where ${where}`);
    assert.equal(r.ok, false, `${table} delete must be refused`);
    assert.match(r.error, /never deleted|immutable/);
  }
}));

test('the audit log cannot be edited', () => as('owner', async (q) => {
  const r = await q.try(`update audit_log set action = 'nothing happened'`);
  assert.equal(r.ok, false);
  assert.match(r.error, /append-only/);
}));

test('archived history survives: an archived record keeps its revisions and its audit trail', () => as('dana', async (q) => {
  const before = await q(`select count(*)::int n from knowledge_revisions where record_id = $1`, [ID.welcomeRecord]);
  await q(`update knowledge_records set archived_at = now() where id = $1`, [ID.welcomeRecord]);
  const afterRevs = await q(`select count(*)::int n from knowledge_revisions where record_id = $1`, [ID.welcomeRecord]);
  assert.equal(afterRevs[0].n, before[0].n);
  assert.equal((await lastAudit(q, 'knowledge_records', ID.welcomeRecord))[0].action, 'archive');
}));

test('erasing a whole church works only when the erase is declared, and only for that church', () => as('owner', async (q) => {
  // 0024: only a church terminated longer ago than the retention period can be erased.
  await q(`update churches set status = 'terminated' where id = $1`, [CHURCH.cedar]);
  await q(`update churches set terminated_at = now() - interval '31 days' where id = $1`, [CHURCH.cedar]);
  const refused = await q.try(`delete from churches where id = $1`, [CHURCH.cedar]);
  assert.equal(refused.ok, false, 'an undeclared church delete must be refused');
  await q(`select set_config('missionform.erasing_church', $1, true)`, [CHURCH.riverbend]);
  const wrong = await q.try(`delete from churches where id = $1`, [CHURCH.cedar]);
  assert.equal(wrong.ok, false, 'declaring one church must not erase another');
  await q(`select set_config('missionform.erasing_church', $1, true)`, [CHURCH.cedar]);
  await q(`delete from churches where id = $1`, [CHURCH.cedar]);
  const [{ n }] = await q(`select (select count(*) from people where church_id = $1) + (select count(*) from audit_log where church_id = $1) as n`, [CHURCH.cedar]);
  assert.equal(Number(n), 0);
  const [{ r }] = await q(`select count(*)::int r from people where church_id = $1`, [CHURCH.riverbend]);
  assert.ok(r > 0, 'the other church is untouched');
}));
