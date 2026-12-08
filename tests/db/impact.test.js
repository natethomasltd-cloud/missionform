// MF-022: before a document change is approved, the people deciding see every pathway and lesson that teaches it,
// and how many people are on those pathways now. Other churches see nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID } from './helpers.js';

after(end);

test('a document lists every pathway step that teaches it, with the people on it now', () => as('dana', async (q) => {
  const rows = await q(`select pathway, version, status, step_key, people_on_it from knowledge_impact($1)`, [ID.welcomeRecord]);
  assert.deepEqual(rows, [{ pathway: 'Greeter', version: 1, status: 'published', step_key: 'welcome', people_on_it: 1 }]);
}));

test('another church sees nothing of it', () => as('elena', async (q) => {
  assert.equal((await q(`select count(*)::int n from knowledge_impact($1)`, [ID.welcomeRecord]))[0].n, 0);
}));

test('a procedure update can only point at a document of the same church', () => as('owner', async (q) => {
  const r = await q.try(`insert into procedure_updates (church_id, ministry_id, title, published_by, record_id) values ($1, $2, 'x', $3, $4)`,
    [CHURCH.cedar, '12000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000005', ID.welcomeRecord]);
  assert.equal(r.ok, false); assert.equal(r.code, '23503');
}));
