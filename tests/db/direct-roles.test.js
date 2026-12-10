// MF-D-39: a ministry can hold roles directly, on one hidden team that follows the ministry (0028).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH, ID } from './helpers.js';

after(end);
const C = CHURCH.riverbend;

test('a ministry gets one direct-roles team, named after it and following its name', () => as('dana', async (q) => {
  const [{ t }] = await q(`select ministry_direct_team($1, $2) as t`, [C, ID.riverbendFI]);
  const [{ t: again }] = await q(`select ministry_direct_team($1, $2) as t`, [C, ID.riverbendFI]);
  assert.equal(again, t, 'made once, then reused');
  await q(`insert into serving_roles (church_id, team_id, name) values ($1, $2, 'Café host')`, [C, t]);
  const [m] = await q(`select name from ministries where id = $1`, [ID.riverbendFI]);
  assert.equal((await q(`select name, direct from teams where id = $1`, [t]))[0].name, m.name);

  await q(`update ministries set name = 'Guest Experience' where id = $1`, [ID.riverbendFI]);
  assert.equal((await q(`select name from teams where id = $1`, [t]))[0].name, 'Guest Experience', 'renaming the ministry renames its hidden team');
}));

test('a direct team can’t become a named one, or move to another ministry', () => as('dana', async (q) => {
  const [{ t }] = await q(`select ministry_direct_team($1, $2) as t`, [C, ID.riverbendFI]);
  assert.equal((await q.try(`update teams set direct = false where id = $1`, [t])).ok, false);
  const [other] = await q(`select id from ministries where church_id = $1 and id <> $2 limit 1`, [C, ID.riverbendFI]);
  if (other) assert.equal((await q.try(`update teams set ministry_id = $2 where id = $1`, [t, other.id])).ok, false);
  const [named] = await q(`select id from teams where church_id = $1 and not direct limit 1`, [C]);
  assert.equal((await q.try(`update teams set direct = true where id = $1`, [named.id])).ok, false, 'nor the other way round');
  assert.equal((await q.try(`insert into teams (church_id, ministry_id, name, direct) values ($1, $2, 'Second', true)`, [C, ID.riverbendFI])).ok, false,
    'one direct team per ministry');
}));

test('only a church admin makes one, and only in their own church', () => as('ben', async (q) => {
  const r = await q.try(`select ministry_direct_team($1, $2)`, [C, ID.riverbendFI]);
  assert.equal(r.ok, false); assert.match(r.error, /church admin/);
}));

test('another church’s admin can’t reach in', () => as('elena', async (q) => {
  const r = await q.try(`select ministry_direct_team($1, $2)`, [C, ID.riverbendFI]);
  assert.equal(r.ok, false);
}));
