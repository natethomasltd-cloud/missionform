import 'server-only';
import { withUser, type Query } from './db';
import type { Session } from './session';
import { openTokens, sealTokens } from './token-vault';

// MF-021: the read-only Planning Center import. This file only reads from Planning Center (GET, plus the OAuth
// token refresh); every write is the database's, through apply_planning_center_snapshot() as the signed-in admin.
// Endpoints as documented at api.planningcenteronline.com/docs (checked 2026-12-09) and as the fictional dev org
// (Vigilem Church) returned them.
const BASE = 'https://api.planningcenteronline.com';
const USER_AGENT = 'MissionForm (Planning Center integration)';
const PAGE = 100;
const MAX_PAGES = 50;                       // 5,000 people or teams: a stop, not a limit any church should meet

type Tokens = { access_token: string; refresh_token: string; created_at?: number; expires_in?: number };
type Resource = { id: string; type: string; attributes: Record<string, unknown>; relationships?: Record<string, { data: { id: string; type: string } | { id: string; type: string }[] | null }> };
type Doc = { data: Resource[]; included?: Resource[]; meta?: { next?: { offset?: number } }; links?: { next?: string } };
export type Diagnostic = { path: string; status: number; ms: number; remaining?: string | null };

export type SyncResult = { ok: true; counts: Record<string, number> } | { ok: false; reason: string };

class PcoError extends Error { constructor(message: string, readonly status: number) { super(message); } }

function client() {
  const id = process.env.PCO_CLIENT_ID?.trim();
  const secret = process.env.PCO_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new PcoError('Planning Center isn’t set up on this server (PCO_CLIENT_ID and PCO_CLIENT_SECRET).', 0);
  return { id, secret };
}

// The access token lasts two hours; refresh a little early. A refused refresh means the admin connects again.
async function freshTokens(q: Query, churchId: string, t: Tokens): Promise<Tokens> {
  const issued = (t.created_at ?? 0) * 1000;
  if (issued && Date.now() < issued + ((t.expires_in ?? 7200) - 300) * 1000) return t;
  const { id, secret } = client();
  const res = await fetch(`${BASE}/oauth/token`, {
    method: 'POST', cache: 'no-store',
    headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: id, client_secret: secret }),
  });
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) {
      await q(`select store_planning_center_tokens($1, null, null, null)`, [churchId]);
      throw new PcoError('Planning Center needs you to connect again (the saved sign-in has expired).', res.status);
    }
    throw new PcoError(`Planning Center couldn’t refresh the connection (status ${res.status}). Try again in a few minutes.`, res.status);
  }
  const n = (await res.json()) as Tokens;
  const next = { access_token: n.access_token, refresh_token: n.refresh_token ?? t.refresh_token, created_at: n.created_at ?? Math.floor(Date.now() / 1000), expires_in: n.expires_in ?? 7200 };
  const { ciphertext, keyVersion } = sealTokens(next);
  await q(`select store_planning_center_tokens($1, $2, $3, $4)`, [churchId, ciphertext, keyVersion, new Date((next.created_at + next.expires_in) * 1000)]);
  return next;
}

function reader(token: string, diagnostics: Diagnostic[]) {
  return async function get(path: string): Promise<Doc> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const started = Date.now();
      const res = await fetch(`${BASE}${path}`, { cache: 'no-store', headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', Authorization: `Bearer ${token}` } });
      // Paths only, never query values or bodies: nothing personal goes into the sync history.
      diagnostics.push({ path: path.split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:id'), status: res.status, ms: Date.now() - started, remaining: res.headers.get('x-pco-api-request-rate-count') });
      if (res.status === 429) {
        const wait = Math.min(20, Number(res.headers.get('retry-after') ?? '5'));
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
      if (res.status === 401) throw new PcoError('Planning Center didn’t accept the saved sign-in. Connect again.', 401);
      if (res.status === 403) throw new PcoError('Planning Center refused access. Connect again with an account that can see People and Services.', 403);
      if (!res.ok) throw new PcoError(`Planning Center returned status ${res.status}. Try again in a few minutes.`, res.status);
      return (await res.json()) as Doc;
    }
    throw new PcoError('Planning Center is busy (rate limited). Try again in a minute.', 429);
  };
}

async function all(get: (p: string) => Promise<Doc>, path: string): Promise<Doc> {
  const out: Doc = { data: [], included: [] };
  const sep = path.includes('?') ? '&' : '?';
  for (let page = 0, offset = 0; page < MAX_PAGES; page++) {
    const d = await get(`${path}${sep}per_page=${PAGE}&offset=${offset}`);
    out.data.push(...d.data); out.included!.push(...(d.included ?? []));
    if (!d.links?.next || d.data.length < PAGE) return out;
    offset += PAGE;
  }
  return out;
}

// Planning Center writes a plan person's status as C, U or D (or spelled out).
const STATUS: Record<string, string> = { c: 'confirmed', confirmed: 'confirmed', u: 'unconfirmed', unconfirmed: 'unconfirmed', d: 'declined', declined: 'declined' };
const one = (r: Resource, rel: string) => { const d = r.relationships?.[rel]?.data; return Array.isArray(d) ? d[0]?.id : d?.id; };
const many = (r: Resource, rel: string) => { const d = r.relationships?.[rel]?.data; return Array.isArray(d) ? d.map((x) => x.id) : d ? [d.id] : []; };

// Reads the People roster and the Services teams, positions and position assignments.
async function snapshot(get: (p: string) => Promise<Doc>) {
  const people = await all(get, '/people/v2/people?fields[Person]=first_name,last_name,child,status,passed_background_check');
  const teamsDoc = await all(get, '/services/v2/teams?include=team_positions,service_types');
  const positionsById = new Map((teamsDoc.included ?? []).filter((r) => r.type === 'TeamPosition').map((p) => [p.id, String(p.attributes.name ?? '')]));
  const serviceTypes = new Map((teamsDoc.included ?? []).filter((r) => r.type === 'ServiceType').map((t) => [t.id, String(t.attributes.name ?? '')]));
  const teams = [];
  const teamServiceTypes: Record<string, string> = {};
  for (const t of teamsDoc.data) {
    if (t.attributes.archived_at) continue;
    const positions = many(t, 'team_positions').map((id) => ({ id, name: positionsById.get(id) ?? 'Position' }));
    const serviceType = one(t, 'service_types');
    const members: { person: string; position: string }[] = [];
    if (serviceType) {
      for (const p of positions) {
        const a = await all(get, `/services/v2/service_types/${serviceType}/team_positions/${p.id}/person_team_position_assignments?include=person`);
        for (const r of a.data) { const person = one(r, 'person'); if (person) members.push({ person, position: p.id }); }
      }
    }
    teams.push({ id: t.id, name: String(t.attributes.name ?? ''), positions, members });
    if (serviceType) teamServiceTypes[t.id] = serviceType;
  }
  // Schedules: who is on each plan in the next 8 weeks (MF-D-40). Upcoming only; no history is kept.
  const windowStart = new Date();
  const windowEnd = new Date(windowStart.getTime() + 56 * 86400_000);
  const schedule: Record<string, unknown>[] = [];
  for (const [st, stName] of serviceTypes) {
    const plans = await all(get, `/services/v2/service_types/${st}/plans?filter=future&order=sort_date`);
    for (const plan of plans.data) {
      const starts = new Date(String(plan.attributes.sort_date ?? ''));
      if (Number.isNaN(starts.getTime()) || starts >= windowEnd) continue;
      const roster = await all(get, `/services/v2/service_types/${st}/plans/${plan.id}/team_members?include=person,team`);
      for (const m of roster.data) {
        const status = STATUS[String(m.attributes.status ?? '').toLowerCase()];
        const person = one(m, 'person');
        if (!status || !person) continue;
        schedule.push({ id: m.id, plan: plan.id, starts_at: starts.toISOString(), title: plan.attributes.title ?? plan.attributes.dates ?? null,
          service_type: stName, person, team: one(m, 'team') ?? null, position: String(m.attributes.team_position_name ?? ''), status });
      }
    }
  }
  // Campuses may not be turned on for a church; none is not an error.
  let campuses: { id: string; name: string }[] = [];
  try { campuses = (await all(get, '/people/v2/campuses')).data.map((c) => ({ id: c.id, name: String(c.attributes.name ?? 'Campus') })); }
  catch (e) { if (!(e instanceof PcoError) || (e.status !== 403 && e.status !== 404)) throw e; }

  // Workflows and their steps, for linking pathways (MF-050). A connection that can't see workflows isn't an error.
  let workflows: { id: string; name: string; steps: { id: string; name: string; sequence: number }[] }[] = [];
  try {
    const wf = await all(get, '/people/v2/workflows?include=steps');
    const steps = new Map((wf.included ?? []).filter((r) => r.type === 'WorkflowStep').map((r) => [r.id, r]));
    workflows = wf.data.filter((w) => !w.attributes.archived_at).map((w) => ({ id: w.id, name: String(w.attributes.name ?? 'Workflow'),
      steps: many(w, 'steps').map((id) => steps.get(id)).filter((x): x is Resource => !!x)
        .map((x) => ({ id: x.id, name: String(x.attributes.name ?? 'Step'), sequence: Number(x.attributes.sequence ?? 0) })).sort((a, b) => a.sequence - b.sequence) }));
  } catch (e) { if (!(e instanceof PcoError) || (e.status !== 403 && e.status !== 404)) throw e; }

  // Background checks: each person's current check with its full status (0034). Read-only; none is not an error.
  const backgroundChecks: { person: string; status: string; at: string | null }[] = [];
  try {
    const bc = await all(get, '/people/v2/background_checks?filter=current&include=person');
    for (const b of bc.data) {
      const person = one(b, 'person');
      if (person && b.attributes.status) backgroundChecks.push({ person, status: String(b.attributes.status), at: (b.attributes.status_updated_at as string | null) ?? null });
    }
  } catch (e) { if (!(e instanceof PcoError) || (e.status !== 403 && e.status !== 404)) throw e; }
  const hasCheck = new Set(backgroundChecks.map((b) => b.person));

  return {
    background_checks: backgroundChecks,
    window_start: windowStart.toISOString(), window_end: windowEnd.toISOString(), campuses, schedule, workflows, team_service_types: teamServiceTypes,
    people: people.data.map((p) => ({ id: p.id, first_name: p.attributes.first_name, last_name: p.attributes.last_name,
      child: p.attributes.child === true, status: p.attributes.status ?? 'active', passed_background_check: hasCheck.has(p.id) ? null : p.attributes.passed_background_check ?? null })),
    teams,
  };
}

// The whole sync, as the signed-in admin. Planning Center is read outside any database transaction; the snapshot
// is applied in one. A failure is recorded as a run with its reason, so it shows in setup and can be retried.
export async function syncPlanningCenter(session: Session, churchId: string): Promise<SyncResult> {
  const diagnostics: Diagnostic[] = [];
  try {
    const tokens = await withUser(session, async (q) => {
      const [tok] = await q<{ scopes: string[]; token_ciphertext: Buffer }>(`select scopes, token_ciphertext from planning_center_tokens($1)`, [churchId]);
      if (!tok.scopes.includes('services')) throw new PcoError('Connect Planning Center again so MissionForm can read your Services teams.', 0);
      return freshTokens(q, churchId, openTokens<Tokens>(tok.token_ciphertext));
    });
    const snap = await snapshot(reader(tokens.access_token, diagnostics));
    const counts = await withUser(session, async (q) => {
      const [r] = await q<{ run: string }>(`select start_planning_center_sync($1) as run`, [churchId]);
      const [{ counts }] = await q<{ counts: Record<string, number> }>(`select apply_planning_center_snapshot($1, $2, $3, $4) as counts`,
        [churchId, r.run, JSON.stringify(snap), JSON.stringify(diagnostics)]);
      const [{ s }] = await q<{ s: Record<string, number> }>(`select apply_planning_center_schedule($1, $2, $3) as s`,
        [churchId, r.run, JSON.stringify({ window_start: snap.window_start, window_end: snap.window_end, campuses: snap.campuses, schedule: snap.schedule })]);
      await q(`select apply_planning_center_workflows($1, $2, $3)`, [churchId, JSON.stringify(snap.workflows), JSON.stringify(snap.team_service_types)]);
      await q(`select apply_planning_center_background_checks($1, $2)`, [churchId, JSON.stringify(snap.background_checks)]);
      return { ...counts, scheduled: s.scheduled, campuses_seen: s.campuses };
    });
    return { ok: true, counts };
  } catch (e) {
    const known = e instanceof PcoError || (e instanceof Error && /Planning Center|church admin|already running/.test(e.message));
    const reason = known ? (e as Error).message : 'The sync didn’t finish. Try again.';
    if (!known) console.error('planning center sync failed:', (e as Error)?.message);
    try {
      await withUser(session, async (q) => {
        const [r] = await q<{ run: string }>(`select start_planning_center_sync($1) as run`, [churchId]);
        await q(`select fail_planning_center_sync($1, $2, $3, $4)`, [churchId, r.run, reason, JSON.stringify(diagnostics)]);
      });
    } catch { /* not an admin, or a run already going: nothing more to record */ }
    return { ok: false, reason };
  }
}

// ── What setup shows ────────────────────────────────────────────────────────────────────────────────────────
export type PcoPosition = { external_id: string; name: string; serving_role_id: string | null; left_out: boolean; people: number };
export type PcoTeam = { external_id: string; name: string; team_id: string | null; ignored: boolean; shadow_position: string | null; positions: PcoPosition[] };
export type PcoPerson = { external_id: string; name: string; person_id: string | null; person_name: string | null; held_reason: string | null; status: string };
export type PcoImportView = {
  runs: { id: string; started_at: string; outcome: string | null; counts: Record<string, number>; reason: string | null }[];
  teams: PcoTeam[];
  people: PcoPerson[];
  unlinkedPeople: { id: string; display_name: string }[];
  roles: { id: string; name: string; team: string; ministry: string; direct: boolean }[];
  localTeams: { id: string; name: string; ministry: string; direct: boolean }[];
  ministries: { id: string; name: string }[];
  queue: { serving_id: string; person_name: string; role_name: string; team_name: string }[];
  upcoming: { starts_at: string; plan_title: string | null; service_type: string | null; person_id: string | null; person_name: string;
    serving_role_id: string | null; role_name: string | null; position_name: string; status: string }[];
  campuses: { external_id: string; name: string; campus_id: string | null; left_out: boolean }[];
  localCampuses: { id: string; name: string }[];
  toResolve: { positions: number; people: number; campuses: number; writes: number };
  writes: {
    on: { workflow_cards: boolean; shadow_schedule: boolean };
    workflows: { external_id: string; name: string; steps: { id: string; name: string; sequence: number }[] }[];
    pathways: { id: string; name: string; ministry: string; stages: { key: string; name: string }[]; workflow: string | null; stage_map: Record<string, string> }[];
    items: { id: string; kind: string; status: string; detail: string | null; created_at: string; person: string | null }[];
  };
};

export async function planningCenterImport(session: Session, churchId: string): Promise<PcoImportView> {
  const v: PcoImportView = await withUser(session, async (q): Promise<PcoImportView> => {
    const teams = await q<Omit<PcoTeam, 'positions'> & { positions: PcoPosition[] | null }>(`
      select t.external_id, t.name, t.team_id, t.ignored_at is not null as ignored, t.shadow_position,
        (select jsonb_agg(jsonb_build_object('external_id', p->>'id', 'name', coalesce(x.name, p->>'name'), 'serving_role_id', x.serving_role_id,
                  'left_out', x.left_out_at is not null,
                  'people', (select count(*) from jsonb_array_elements(t.members) m where m->>'position' = p->>'id')) order by p->>'name')
           from jsonb_array_elements(t.positions) p
           left join planning_center_positions x on x.church_id = t.church_id and x.external_org_id = t.external_org_id and x.external_id = p->>'id') as positions
        from planning_center_teams t
        join integration_connections c on c.church_id = t.church_id and c.provider = 'planning_center' and c.status <> 'revoked' and c.external_org_id = t.external_org_id
       where t.church_id = $1 order by t.ignored_at is not null, t.name`, [churchId]);
    const shaped = teams.map((t) => ({ ...t, positions: t.positions ?? [] }));
    const campuses = await q<{ external_id: string; name: string; campus_id: string | null; left_out: boolean }>(
      `select external_id, name, campus_id, left_out_at is not null as left_out from planning_center_campuses where church_id = $1 order by name`, [churchId]);
    const people = await q<PcoPerson>(`select pp.external_id, pp.name, pp.person_id, p.display_name as person_name, pp.held_reason, pp.status
        from planning_center_people pp left join people p on p.id = pp.person_id
       where pp.church_id = $1 order by pp.held_reason = 'same_name' desc nulls last, pp.name`, [churchId]);
    return {
      runs: await q(`select id, started_at, outcome, counts, (select d->>'reason' from jsonb_array_elements(diagnostics) d where d ? 'reason' limit 1) as reason
        from sync_runs where church_id = $1 and finished_at is not null order by started_at desc limit 8`, [churchId]),
      teams: shaped,
      people,
      unlinkedPeople: await q(`select p.id, p.display_name from people p where p.church_id = $1 and p.archived_at is null
        and not exists (select 1 from external_ids x where x.church_id = p.church_id and x.local_table = 'people' and x.local_id = p.id) order by 2`, [churchId]),
      roles: await q(`select r.id, r.name, t.name as team, m.name as ministry, t.direct from serving_roles r join teams t on t.id = r.team_id join ministries m on m.id = t.ministry_id
        where r.church_id = $1 and r.archived_at is null and t.archived_at is null and m.archived_at is null order by m.name, t.name, r.name`, [churchId]),
      localTeams: await q(`select t.id, t.name, m.name as ministry, t.direct from teams t join ministries m on m.id = t.ministry_id
        where t.church_id = $1 and t.archived_at is null and m.archived_at is null order by m.name, t.name`, [churchId]),
      ministries: await q(`select id, name from ministries where church_id = $1 and archived_at is null order by name`, [churchId]),
      queue: await q(`select serving_id, person_name, role_name, team_name from pathways_queue($1)`, [churchId]),
      upcoming: await q(`select * from planning_center_upcoming($1, 56)`, [churchId]),
      campuses,
      localCampuses: await q(`select id, name from campuses where church_id = $1 and archived_at is null order by name`, [churchId]),
      writes: {
        on: (await q<{ workflow_cards: boolean; shadow_schedule: boolean }>(`select pco_write_on($1, 'workflow_cards') as workflow_cards, pco_write_on($1, 'shadow_schedule') as shadow_schedule`, [churchId]))[0],
        workflows: await q(`select w.external_id, w.name, w.steps from planning_center_workflows w join integration_connections c on c.church_id = w.church_id
          and c.provider = 'planning_center' and c.status <> 'revoked' and c.external_org_id = w.external_org_id where w.church_id = $1 order by w.name`, [churchId]),
        // Grouped by ministry, linked ones first in each.
        pathways: await q(`select p.id, p.name, coalesce(m.name, 'Other') as ministry, l.workflow_external_id as workflow, coalesce(l.stage_map, '{}') as stage_map,
            coalesce((select jsonb_agg(jsonb_build_object('key', s.stage_key, 'name', s.stage_name) order by s.pos)
                        from pathway_stage_list((select v2.id from pathway_versions v2 where v2.pathway_id = p.id and v2.status = 'published' order by v2.version desc limit 1)) s), '[]') as stages
          from pathways p
          left join serving_roles r on r.id = p.serving_role_id left join teams t on t.id = r.team_id left join ministries m on m.id = t.ministry_id
          left join planning_center_pathway_links l on l.church_id = p.church_id and l.pathway_id = p.id
         where p.church_id = $1 and p.archived_at is null and not p.is_foundation
         order by coalesce(m.name, 'Other'), l.workflow_external_id is null, p.name`, [churchId]),
        items: await q(`select o.id, o.kind, o.status, o.detail, o.created_at, pe.display_name as person from planning_center_outbox o
            left join enrollments e on e.id = o.enrollment_id left join people pe on pe.id = e.person_id
           where o.church_id = $1 and (o.status <> 'done' or o.done_at > now() - interval '14 days') order by (o.status = 'needs_admin') desc, o.created_at desc limit 30`, [churchId]),
      },
      toResolve: {
        writes: 0,
        campuses: campuses.filter((c) => !c.campus_id && !c.left_out).length,
        positions: shaped.filter((t) => !t.ignored).reduce((n, t) => n + t.positions.filter((p) => !p.serving_role_id && !p.left_out).length, 0),
        people: people.filter((p) => p.held_reason === 'same_name').length,
      },
    };
  });
  v.toResolve.writes = v.writes.items.filter((x) => x.status === 'needs_admin').length;
  return v;
}
