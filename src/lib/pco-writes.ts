import 'server-only';
import { withUser } from './db';
import type { Session } from './session';
import { openTokens, sealTokens } from './token-vault';

// MF-050 (MF-D-36, MF-D-42): carry out queued Planning Center writes, as the signed-in leader, mentor or admin.
// Check, act, verify: every write re-reads Planning Center first and acts only when what it finds is what
// MissionForm expects; anything else stops for an admin with the reason. Nothing is ever deleted in Planning
// Center. Endpoints as documented at api.planningcenteronline.com/docs (checked 2026-12-10).
const BASE = 'https://api.planningcenteronline.com';
const UA = 'MissionForm (Planning Center integration)';
type Tokens = { access_token: string; refresh_token: string; created_at?: number; expires_in?: number };
type Res = { id: string; type: string; attributes: Record<string, unknown>; relationships?: Record<string, { data: { id: string } | { id: string }[] | null }> };
type Doc = { data: Res | Res[]; included?: Res[]; links?: { next?: string } };
type Item = { id: string; kind: string; payload: Record<string, string>; attempts: number; enrollment_id: string | null;
  card: { card_external_id: string; current_step: string | null } | null;
  shadow: { plan_external_id: string; plan_person_external_id: string; service_type_external_id: string; declined_at: string | null } | null;
  still_on: boolean; token_ciphertext: Buffer; external_org_id: string };
type Outcome = { status: 'done' | 'needs_admin' | 'pending'; detail: string; result?: Record<string, string | null> };

class Http extends Error { constructor(readonly status: number, message: string) { super(message); } }
const rel = (r: Res, name: string) => { const d = r.relationships?.[name]?.data; return Array.isArray(d) ? d[0]?.id ?? null : d?.id ?? null; };

function client(token: string) {
  const call = async (method: string, path: string, body?: unknown): Promise<Doc | null> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`${BASE}${path}`, { method, cache: 'no-store', body: body ? JSON.stringify(body) : undefined,
        headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, Math.min(20, Number(res.headers.get('retry-after') ?? '5')) * 1000)); continue; }
      if (res.status === 403) throw new Http(403, 'This Planning Center connection isn’t allowed to make that change. Connect again with an account that can edit People workflows and Services schedules.');
      if (res.status === 401) throw new Http(401, 'Planning Center didn’t accept the saved sign-in. Connect again.');
      if (!res.ok) throw new Http(res.status, `Planning Center returned status ${res.status} on ${method} ${path.split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:id')}.`);
      return res.status === 204 ? null : ((await res.json()) as Doc);
    }
    throw new Http(429, 'Planning Center is busy. It will be tried again.');
  };
  const all = async (path: string): Promise<{ data: Res[]; included: Res[] }> => {
    const out = { data: [] as Res[], included: [] as Res[] };
    for (let offset = 0, page = 0; page < 20; page++, offset += 100) {
      const d = (await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&offset=${offset}`))!;
      const rows = Array.isArray(d.data) ? d.data : [d.data];
      out.data.push(...rows); out.included.push(...(d.included ?? []));
      if (!d.links?.next || rows.length < 100) break;
    }
    return out;
  };
  return { call, all };
}

async function freshTokens(t: Tokens, save: (t: Tokens) => Promise<void>): Promise<Tokens> {
  const issued = (t.created_at ?? 0) * 1000;
  if (issued && Date.now() < issued + ((t.expires_in ?? 7200) - 300) * 1000) return t;
  const res = await fetch(`${BASE}/oauth/token`, { method: 'POST', cache: 'no-store',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: process.env.PCO_CLIENT_ID ?? '', client_secret: process.env.PCO_CLIENT_SECRET ?? '' }) });
  if (!res.ok) throw new Http(res.status, 'Planning Center needs you to connect again (the saved sign-in has expired).');
  const n = (await res.json()) as Tokens;
  const next = { access_token: n.access_token, refresh_token: n.refresh_token ?? t.refresh_token, created_at: n.created_at ?? Math.floor(Date.now() / 1000), expires_in: n.expires_in ?? 7200 };
  await save(next);
  return next;
}

// ── One write each ──────────────────────────────────────────────────────────────────────────────────────────
type Api = ReturnType<typeof client>;
const cardsFor = async (api: Api, person: string, workflow: string) =>
  (await api.all(`/people/v2/people/${person}/workflow_cards?include=current_step`)).data.filter((c) => rel(c, 'workflow') === workflow);
const open = (c: Res) => !c.attributes.removed_at && !c.attributes.completed_at;

async function createCard(api: Api, it: Item, known: Map<string, string>): Promise<Outcome> {
  const { person, workflow } = it.payload;
  if (it.card) return { status: 'done', detail: 'The card was already linked.', result: { card: it.card.card_external_id, step: it.card.current_step } };
  const cards = await cardsFor(api, person, workflow);
  const live = cards.filter(open);
  if (live.length === 1) {
    known.set(it.enrollment_id!, live[0].id);
    return { status: 'done', detail: 'Linked to the person’s existing card in this workflow.', result: { card: live[0].id, step: rel(live[0], 'current_step') } };
  }
  if (live.length > 1) return { status: 'needs_admin', detail: `This person has ${live.length} open cards in this workflow. Remove the extra ones in Planning Center, then retry.` };
  if (cards.length) return { status: 'needs_admin', detail: 'This person has a removed or completed card in this workflow. Restore it in Planning Center, then retry, or drop this item.' };
  const made = (await api.call('POST', `/people/v2/workflows/${workflow}/cards`, { data: { type: 'WorkflowCard', attributes: { person_id: person } } }))!;
  const card = made.data as Res;
  known.set(it.enrollment_id!, card.id);
  return { status: 'done', detail: 'Card created.', result: { card: card.id, step: rel(card, 'current_step') } };
}

async function promoteCard(api: Api, it: Item, known: Map<string, string>): Promise<Outcome> {
  const { person, workflow, from_step } = it.payload;
  const cardId = it.card?.card_external_id ?? known.get(it.enrollment_id ?? '');
  if (!cardId) return { status: 'pending', detail: 'Waiting for the card to be created first.' };
  const card = (await api.call('GET', `/people/v2/people/${person}/workflow_cards/${cardId}?include=current_step`))!.data as Res;
  if (!open(card)) return { status: 'needs_admin', detail: 'The card was removed or completed in Planning Center. MissionForm left it alone.' };
  const at = rel(card, 'current_step');
  if (at !== from_step) {
    // Already past it (a retry after the move went through) is fine; anywhere else is drift.
    const steps = (await api.all(`/people/v2/workflows/${workflow}/steps`)).data;
    const seq = (id: string | null) => Number(steps.find((s) => s.id === id)?.attributes.sequence ?? -1);
    if (at && seq(at) > seq(from_step)) return { status: 'done', detail: 'The card had already moved past this step.', result: { card: cardId, step: at } };
    return { status: 'needs_admin', detail: 'The card is on a different step than MissionForm expected (it was moved in Planning Center). MissionForm left it alone.' };
  }
  await api.call('POST', `/people/v2/people/${person}/workflow_cards/${cardId}/promote`);
  const after = (await api.call('GET', `/people/v2/people/${person}/workflow_cards/${cardId}?include=current_step`))!.data as Res;
  return { status: 'done', detail: 'Card moved to the next step.', result: { card: cardId, step: rel(after, 'current_step') } };
}

// 0034: move the person's card forward to the step for the furthest stage they've reached. Forward only: a card
// already there or further is left alone. One promote at a time, each read back, so a card moved in Planning
// Center in the meantime stops the move instead of being pushed past where someone put it.
async function moveCard(api: Api, it: Item): Promise<Outcome> {
  const { person, workflow, to_step } = it.payload;
  const live = (await cardsFor(api, person, workflow)).filter(open);
  if (live.length === 0) return it.attempts >= 5
    ? { status: 'needs_admin', detail: 'There’s no open card for this person in this workflow. Retry after the card is created, or drop this item.' }
    : { status: 'pending', detail: 'Waiting for the card to be created first.' };
  if (live.length > 1) return { status: 'needs_admin', detail: `This person has ${live.length} open cards in this workflow. Remove the extra ones in Planning Center, then retry.` };
  const steps = (await api.all(`/people/v2/workflows/${workflow}/steps`)).data;
  const seq = (id: string | null) => Number(steps.find((s) => s.id === id)?.attributes.sequence ?? -1);
  const target = seq(to_step);
  if (target < 0) return { status: 'needs_admin', detail: 'That step is no longer in the workflow. Sync now and check the pathway’s stages, then retry.' };
  const cardId = live[0].id;
  let at = rel(live[0], 'current_step');
  for (let n = 0; n < steps.length && seq(at) < target; n++) {
    const before = seq(at);
    await api.call('POST', `/people/v2/people/${person}/workflow_cards/${cardId}/promote`);
    const now = (await api.call('GET', `/people/v2/people/${person}/workflow_cards/${cardId}?include=current_step`))!.data as Res;
    if (!open(now)) return { status: 'needs_admin', detail: 'The card was completed or removed while moving it. MissionForm left it there.', result: { card: cardId, step: null } };
    at = rel(now, 'current_step');
    if (seq(at) <= before) return { status: 'needs_admin', detail: 'The card didn’t move forward as expected. MissionForm stopped and left it alone.', result: { card: cardId, step: at } };
  }
  return { status: 'done', detail: seq(at) === target ? 'Card moved to the stage the person has reached.' : 'The card was already at or past that step.',
    result: { card: cardId, step: at } };
}

async function scheduleShadow(api: Api, it: Item): Promise<Outcome> {
  const { person, sunday, team, service_type: st, position, note } = it.payload;
  if (it.shadow) return { status: 'done', detail: 'Already on the plan.', result: { plan: it.shadow.plan_external_id, plan_person: it.shadow.plan_person_external_id } };
  if (!it.still_on) return { status: 'done', detail: 'The shadow Sunday changed before it was scheduled. Nothing was added.' };
  const noon = new Date(`${sunday}T12:00:00Z`).getTime();
  const plans = (await api.all(`/services/v2/service_types/${st}/plans?filter=future&order=sort_date`)).data;
  const plan = plans.find((p) => Math.abs(new Date(String(p.attributes.sort_date)).getTime() - noon) < 18 * 3600_000);
  if (!plan) return { status: 'needs_admin', detail: `There’s no plan for Sunday ${sunday} in Planning Center yet. Create it, then retry.` };
  const roster = (await api.all(`/services/v2/service_types/${st}/plans/${plan.id}/team_members?include=person,team`)).data;
  const there = roster.find((m) => rel(m, 'person') === person && rel(m, 'team') === team && String(m.attributes.team_position_name ?? '') === position);
  if (there) return { status: 'done', detail: 'Already on the plan in the shadow position.', result: { plan: plan.id, plan_person: there.id } };
  const made = (await api.call('POST', `/services/v2/service_types/${st}/plans/${plan.id}/team_members`, { data: { type: 'PlanPerson',
    attributes: { person_id: person, team_id: team, team_position_name: position, status: 'U', notes: note, prepare_notification: false } } }))!;
  return { status: 'done', detail: 'Added to the plan in the shadow position.', result: { plan: plan.id, plan_person: (made.data as Res).id } };
}

async function declineShadow(api: Api, it: Item): Promise<Outcome> {
  if (!it.shadow) return { status: 'done', detail: 'Nothing had been scheduled for that Sunday.' };
  if (it.shadow.declined_at) return { status: 'done', detail: 'Already declined.' };
  const person = it.payload.person;
  const path = `/services/v2/service_types/${it.shadow.service_type_external_id}/plans/${it.shadow.plan_external_id}/team_members/${it.shadow.plan_person_external_id}`;
  let entry: Res;
  try { entry = (await api.call('GET', path))!.data as Res; } catch (e) { if (e instanceof Http && e.status === 404) return { status: 'done', detail: 'The entry was already gone from the plan.' }; throw e; }
  if (String(entry.attributes.status ?? '').toUpperCase().startsWith('D')) return { status: 'done', detail: 'Already declined in Planning Center.' };
  const who = person ?? rel(entry, 'person');
  await api.call('PATCH', `/services/v2/people/${who}/plan_people/${entry.id}`, { data: { type: 'PlanPerson', id: entry.id,
    attributes: { status: 'D', decline_reason: 'Shadow Sunday changed in MissionForm' } } });
  return { status: 'done', detail: 'Marked declined on the plan (not deleted).' };
}

// ── The loop ────────────────────────────────────────────────────────────────────────────────────────────────
// Best effort and bounded: a few items, a few seconds. Never throws into the action that called it.
export async function workPlanningCenterOutbox(session: Session, churchId: string, budgetMs = 8000): Promise<{ done: number; waiting: number }> {
  const started = Date.now();
  let done = 0, waiting = 0;
  try {
    const items = await withUser(session, (q) => q<Item>(`select * from pco_outbox_claim($1, 10)`, [churchId]));
    if (!items.length) return { done, waiting };
    const tokens = await freshTokens(openTokens<Tokens>(items[0].token_ciphertext), async (t) => {
      const { ciphertext, keyVersion } = sealTokens(t);
      await withUser(session, (q) => q(`select store_planning_center_tokens($1, $2, $3, $4)`, [churchId, ciphertext, keyVersion, new Date(((t.created_at ?? 0) + (t.expires_in ?? 7200)) * 1000)])).catch(() => {});
    });
    const api = client(tokens.access_token);
    const known = new Map<string, string>();
    for (const it of items) {
      let out: Outcome;
      if (Date.now() - started > budgetMs) out = { status: 'pending', detail: 'Will be tried with the next request.' };
      else {
        try {
          out = it.kind === 'create_card' ? await createCard(api, it, known) : it.kind === 'promote_card' ? await promoteCard(api, it, known)
            : it.kind === 'move_card' ? await moveCard(api, it)
            : it.kind === 'schedule_shadow' ? await scheduleShadow(api, it) : await declineShadow(api, it);
        } catch (e) {
          const msg = e instanceof Http ? e.message : 'Something went wrong reaching Planning Center.';
          // Permissions and sign-in need a person; anything else is retried a few times, then waits for an admin.
          out = e instanceof Http && (e.status === 401 || e.status === 403) ? { status: 'needs_admin', detail: msg }
            : { status: it.attempts >= 5 ? 'needs_admin' : 'pending', detail: msg };
        }
      }
      await withUser(session, (q) => q(`select pco_outbox_finish($1, $2, $3, $4, $5)`, [churchId, it.id, out.status, out.detail, out.result ? JSON.stringify(out.result) : null]));
      if (out.status === 'done') done++; else waiting++;
    }
  } catch (e) {
    if (!(e instanceof Http)) console.error('planning center outbox:', (e as Error)?.message);
  }
  return { done, waiting };
}
