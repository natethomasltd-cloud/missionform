// Connecting Planning Center (0025): only a church admin with a second factor, one organization per church,
// tokens written but never readable by anyone signed in.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { as, end, CHURCH } from './helpers.js';

after(end);

const CONNECT = `select connect_planning_center($1, $2, $3, '{openid,people}', now() + interval '2 hours',
  now() + interval '90 days', $4, 1) as id`;
const blob = Buffer.from('fictional-ciphertext');

test('a church admin reconnects their own organization; the tokens are stored and the row is active', () => as('dana', async (q) => {
  const [{ id }] = await q(CONNECT, [CHURCH.riverbend, 'fictional-org-riverbend', 'Riverbend (fictional)', blob]);
  const [c] = await q('select church_id, status, scopes, revoked_at from integration_connections where id = $1', [id]);
  assert.equal(c.church_id, CHURCH.riverbend);
  assert.equal(c.status, 'active');
  assert.deepEqual(c.scopes, ['openid', 'people']);
  const read = await q.try('select token_ciphertext from integration_secrets');
  assert.equal(read.ok, false, 'a signed-in admin must not read tokens back');
}));

test('the tokens are written for the sync job', async () => {
  let id;
  await as('owner', async (q) => {
    await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: '00000000-0000-4000-8000-000000000001', role: 'authenticated', aal: 'aal2' })]);
    await q('set local role authenticated');
    [{ id }] = await q(CONNECT, [CHURCH.riverbend, 'fictional-org-riverbend', 'Riverbend (fictional)', blob]);
    await q('reset role');
    const [s] = await q('select key_version, token_ciphertext from integration_secrets where connection_id = $1', [id]);
    assert.equal(s.key_version, 1);
    assert.deepEqual(s.token_ciphertext, blob);
  });
});

test('without a second factor an admin cannot connect', () => as('dana', async (q) => {
  const r = await q.try(CONNECT, [CHURCH.riverbend, 'fictional-org-riverbend', 'x', blob]);
  assert.equal(r.ok, false);
  assert.equal(r.code, '42501');
}, { aal: 'aal1' }));

test('a ministry leader cannot connect, and nobody can connect another church', async () => {
  await as('ben', async (q) => assert.equal((await q.try(CONNECT, [CHURCH.riverbend, 'fictional-org-riverbend', 'x', blob])).code, '42501'));
  await as('dana', async (q) => assert.equal((await q.try(CONNECT, [CHURCH.cedar, 'fictional-org-cedar', 'x', blob])).code, '42501'));
});

test('one Planning Center organization belongs to one church', () => as('dana', async (q) => {
  const r = await q.try(CONNECT, [CHURCH.riverbend, 'fictional-org-cedar', 'x', blob]);
  assert.equal(r.ok, false);
  assert.match(r.error, /already connected to another church/);
}));

test('a connected church must disconnect before switching organizations, then can', () => as('dana', async (q) => {
  const r = await q.try(CONNECT, [CHURCH.riverbend, 'fictional-org-new', 'x', blob]);
  assert.match(r.error, /Disconnect it first/);
  await q(`update integration_connections set status = 'revoked', revoked_at = now() where church_id = $1`, [CHURCH.riverbend]);
  const ok = await q.try(CONNECT, [CHURCH.riverbend, 'fictional-org-new', 'New (fictional)', blob]);
  assert.equal(ok.ok, true, ok.error);
}));

test('anonymous requests cannot call the function', () => as(null, async (q) => {
  const r = await q.try(CONNECT, [CHURCH.riverbend, 'fictional-org-riverbend', 'x', blob]);
  assert.equal(r.ok, false);
}, { anon: true }));
