'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withUser, type Query } from '@/lib/db';
import { requireSession } from '@/lib/session';
import { syncPlanningCenter } from '@/lib/pco-sync';
import { after } from 'next/server';
import { workPlanningCenterOutbox } from '@/lib/pco-writes';

// Implementation center (MF-018). Each action says what the admin did; row-level security (church admins with a
// second factor) and the database's own checks decide whether it stands.
const Id = z.string().uuid();
const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const path = (slug: string) => `/setup?church=${slug}`;
const go = (slug: string, key: 'ok' | 'err', msg: string, anchor = '', open = ''): never =>
  redirect(`${path(slug)}${open ? `&open=${open}` : ''}&${key}=${encodeURIComponent(msg)}${anchor}`);
// The Setup tab a form came from, so the admin lands back on it.
const tabOf = (form: FormData) => { const t = z.enum(['launch', 'church', 'ministries', 'people', 'connections']).safeParse(form.get('tab')); return t.success ? `&tab=${t.data}` : ''; };
const goTab = (form: FormData, key: 'ok' | 'err', msg: string, anchor = '', open = ''): never => goTab(form, key, msg, `${tabOf(form)}${anchor}`, open);
const text = (form: FormData, name: string, max = 200) => String(form.get(name) ?? '').trim().slice(0, max);

function plain(e: unknown): string {
  const code = (e as { code?: string })?.code; const m = e instanceof Error ? e.message : String(e);
  const w = m.match(/launch is waiting on: (.*)/); if (w) return `Launch is waiting on: ${w[1]}.`;
  if (m.includes('isn\'t in setup')) return 'This church has already launched.';
  if (code === '23505' && m.includes('church_links_one_background_check')) return 'There’s already a background check link. Remove it first, then add the new one.';
  if (code === '23505') return 'That already exists.';
  if (code === '23514') return 'That file type or size isn’t allowed. Use a PNG, JPG or WebP under 512 KB.';
  if (code === '42501' || m.includes('row-level security')) return 'Only a church admin with two-step sign-in can change setup.';
  // The Planning Center import's own messages are written for the admin; show them as they are.
  if (/^(Choose |Give the new team|That (Planning Center|MissionForm team|team|person|role|pathway|item)|Planning Center isn|Only a church admin|This person still|No shadow position)/.test(m)) return m;
  return 'That didn’t save. Try again.';
}
// open: the ministry or team to show expanded afterwards, so the next step (add a team, add a role) is right there.
async function act(form: FormData, fn: (q: Query, church: string) => Promise<unknown>, ok: string | (() => string), anchor = '', open: string | (() => string) = '') {
  const slug = Slug.parse(form.get('church'));
  const session = await requireSession();
  const back = form.get('open') ? Id.parse(form.get('open')) : '';
  let churchId = '';
  try {
    await withUser(session, async (q) => {
      const [c] = await q<{ id: string }>(`select id from churches where slug = $1`, [slug]);
      if (!c) throw Object.assign(new Error('not allowed'), { code: '42501' });
      churchId = c.id;
      await fn(q, c.id);
    });
  } catch (e) { go(slug, 'err', plain(e), `${tabOf(form)}${anchor}`, back); }
  if (churchId) after(() => workPlanningCenterOutbox(session, churchId));
  go(slug, 'ok', typeof ok === 'function' ? ok() : ok, `${tabOf(form)}${anchor}`, (typeof open === 'function' ? open() : open) || back);
}

export async function saveIdentity(form: FormData) {
  const name = text(form, 'name', 80); const display = text(form, 'displayName', 60); const mission = text(form, 'mission', 300);
  const primary = Hex.parse(form.get('primary')); const accent = form.get('accent') ? Hex.parse(form.get('accent')) : null;
  if (!name) goTab(form, 'err', 'Your church needs a name.', '#identity');
  await act(form, (q, c) => q(
    `update churches set name = $2,
       branding = jsonb_strip_nulls(jsonb_build_object('displayName', nullif($3, ''), 'primary', $4::text, 'accent', $5::text)),
       mission = mission || jsonb_build_object('mission', $6::text)
     where id = $1`, [c, name, display, primary, accent, mission]), 'Saved. Every screen now uses your colours.', '#identity');
}

const MIME: Record<string, number[]> = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/webp': [0x52, 0x49, 0x46, 0x46] };
export async function uploadLogo(form: FormData) {
  const slug = Slug.parse(form.get('church'));
  const file = form.get('logo');
  if (!(file instanceof File) || !file.size) go(slug, 'err', 'Choose a logo file first.', '&tab=church#identity');
  const f = file as File;
  const bytes = Buffer.from(await f.arrayBuffer());
  const magic = MIME[f.type];
  if (!magic || f.size > 524288 || !magic.every((b, i) => bytes[i] === b)) go(slug, 'err', 'Use a PNG, JPG or WebP logo under 512 KB.', '&tab=church#identity');
  await act(form, (q, c) => q(
    `insert into church_logos (church_id, mime, bytes, uploaded_by) values ($1, $2, $3, my_person_id($1))
     on conflict (church_id) do update set mime = excluded.mime, bytes = excluded.bytes, uploaded_by = excluded.uploaded_by, at = clock_timestamp()`,
    [c, f.type, bytes]), 'Logo uploaded. Pick colours from it below.', '#identity');
}

export async function addThing(form: FormData) {
  const kind = z.enum(['campus', 'ministry', 'team', 'role']).parse(form.get('kind'));
  // Teams and roles can come several at a time (one per line); the same name twice counts once.
  const seen = new Set<string>();
  const names = form.getAll('name').map((n) => String(n).trim().slice(0, 80))
    .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).slice(0, 25);
  const parent = form.get('parent') ? Id.parse(form.get('parent')) : null;
  if (!names.length) goTab(form, 'err', 'Give it a name.', '', parent ?? '');
  const campus = form.get('campus') ? Id.parse(form.get('campus')) : null;
  const created: string[] = []; const skipped: string[] = [];
  // A role goes on a team, or straight into a ministry (MF-D-39): then onto the ministry's hidden direct team.
  const direct = kind === 'role' && form.get('direct') === '1';
  let roleTeam: string | undefined;
  const teamFor = async (q: Query, c: string) => direct
    ? (await q<{ t: string }>(`select ministry_direct_team($1, $2) as t`, [c, parent]))[0].t : parent!;
  await act(form, async (q, c) => {
    // A name already in the same place (same team, same ministry, the church) is skipped, not added twice.
    const existing = new Set((await q<{ name: string }>(
      kind === 'campus' ? `select name from campuses where church_id = $1 and archived_at is null`
      : kind === 'ministry' ? `select name from ministries where church_id = $1 and archived_at is null`
      : kind === 'team' ? `select name from teams where church_id = $1 and ministry_id = $2 and archived_at is null`
      : `select name from serving_roles where church_id = $1 and team_id = $2 and archived_at is null`,
      kind === 'team' ? [c, parent] : kind === 'role' ? [c, (roleTeam = await teamFor(q, c))] : [c])).map((r) => r.name.toLowerCase()));
    for (const name of names) {
      if (existing.has(name.toLowerCase())) { skipped.push(name); continue; }
      const one = async (sql: string, p: unknown[]) => { created.push((await q<{ id: string }>(sql, p))[0].id); };
      if (kind === 'campus') await one(`insert into campuses (church_id, name) values ($1, $2) returning id`, [c, name]);
      else if (kind === 'ministry') await one(`insert into ministries (church_id, name, safeguarding) values ($1, $2, $3) returning id`, [c, name, form.get('safeguarding') === 'on']);
      else if (kind === 'team') await one(`insert into teams (church_id, ministry_id, campus_id, name) values ($1, $2, $3, $4) returning id`, [c, parent, campus, name]);
      else await one(`insert into serving_roles (church_id, team_id, name) values ($1, $2, $3) returning id`, [c, roleTeam, name]);
    }
    if (!created.length) throw Object.assign(new Error('exists'), { code: '23505' });
  }, () => `Added ${list(names.filter((n) => !skipped.includes(n)))}.` + (skipped.length ? ` ${list(skipped)} ${skipped.length === 1 ? 'was' : 'were'} already there.` : '')
     + (kind === 'ministry' ? ' Now add its first team.' : kind === 'team' ? ' Now add the roles people serve in.' : ''),
  '', () => (kind === 'ministry' || (kind === 'team' && created.length === 1) ? created[0] : kind === 'team' || kind === 'role' ? parent ?? '' : ''));
}
const list = (xs: string[]) => xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

// Rename (and for ministries, whether they work with children; for teams, which campus).
export async function updateThing(form: FormData) {
  const table = z.enum(['campuses', 'ministries', 'teams', 'serving_roles']).parse(form.get('table'));
  const id = Id.parse(form.get('id')); const name = text(form, 'name', 80);
  if (!name) goTab(form, 'err', 'It needs a name.', '', form.get('open') ? String(form.get('open')) : '');
  await act(form, (q) => {
    if (table === 'ministries') return q(`update ministries set name = $2, safeguarding = $3 where id = $1`, [id, name, form.get('safeguarding') === 'on']);
    if (table === 'teams') return q(`update teams set name = $2, campus_id = $3 where id = $1`, [id, name, form.get('campus') ? Id.parse(form.get('campus')) : null]);
    return q(`update ${table} set name = $2 where id = $1`, [id, name]);
  }, 'Saved.');
}

export async function archiveThing(form: FormData) {
  const table = z.enum(['campuses', 'ministries', 'teams', 'serving_roles', 'people']).parse(form.get('table'));
  const id = Id.parse(form.get('id'));
  await act(form, (q) => q(`update ${table} set archived_at = now() where id = $1`, [id]), 'Removed. Anyone who served there keeps their history.', table === 'people' ? '#people' : '');
}

export async function addPerson(form: FormData) {
  const name = text(form, 'name', 80); const email = text(form, 'email', 200).toLowerCase();
  if (!name) goTab(form, 'err', 'Give the person a name.', '#people');
  await act(form, (q, c) => q(`insert into people (church_id, display_name, email) values ($1, $2, nullif($3, ''))`, [c, name, email]), `Added ${name}. Give them a role below.`, '#people');
}

export async function grantRole(form: FormData) {
  const person = Id.parse(form.get('person'));
  const role = z.enum(['church_admin', 'staff', 'ministry_leader', 'mentor', 'volunteer']).parse(form.get('role'));
  // Leaders and mentors work in one ministry, or across the whole church ("all"): a church-wide ministry leader sees
  // every journey and leads every ministry, without the admin's setup powers (MF-D-34).
  const all = form.get('ministry') === 'all';
  const ministry = !all && form.get('ministry') ? Id.parse(form.get('ministry')) : null;
  if ((role === 'ministry_leader' || role === 'mentor') && !ministry && !all) goTab(form, 'err', 'Leaders and mentors work in a ministry, or in all ministries. Choose one.', '#people');
  await act(form, (q, c) => q(`insert into church_memberships (church_id, person_id, role, ministry_id) values ($1, $2, $3, $4)`, [c, person, role, ministry]), all ? 'Role given across all ministries.' : 'Role given.', '#people');
}

export async function revokeRole(form: FormData) {
  const id = Id.parse(form.get('membership'));
  await act(form, (q) => q(`update church_memberships set revoked_at = now() where id = $1`, [id]), 'Role removed. The record of it stays.', '#people');
}

export async function launch(form: FormData) {
  await act(form, (q, c) => q(`select launch_church($1)`, [c]), 'Launched. Your volunteers can start.');
}

// Disconnecting stops MissionForm using the church's Planning Center connection (MF-019). The row stays, marked
// revoked, so the history of who connected and when isn't lost. Revoking the token at Planning Center is the
// sync job's work, since only it can read the tokens.
export async function disconnectPlanningCenter(form: FormData) {
  await act(form, (q, c) => q(`update integration_connections set status = 'revoked', revoked_at = now()
    where church_id = $1 and provider = 'planning_center' and status <> 'revoked'`, [c]), 'Planning Center disconnected. You can connect again at any time.', '#pco');
}

// ── Planning Center import (MF-021) ─────────────────────────────────────────────────────────────────────────
// Read-only: these read from Planning Center and write only to MissionForm, through the database's functions.
export async function syncPlanningCenterNow(form: FormData) {
  const slug = Slug.parse(form.get('church'));
  const session = await requireSession();
  const [c] = await withUser(session, (q) => q<{ id: string }>(`select id from churches where slug = $1`, [slug]));
  if (!c) go(slug, 'err', 'Only a church admin with two-step sign-in can sync Planning Center.', '&tab=connections#pco');
  const r = await syncPlanningCenter(session, c.id);
  if (!r.ok) go(slug, 'err', r.reason, '&tab=connections#pco');
  const n = r.ok ? r.counts : {};
  const parts = [`${n.people_added ?? 0} people added`, `${n.servings_opened ?? 0} new on teams`];
  if (n.teams_waiting) parts.push(`${n.teams_waiting} team${n.teams_waiting === 1 ? '' : 's'} to link`);
  if (n.people_held) parts.push(`${n.people_held} to match`);
  go(slug, 'ok', `Synced with Planning Center: ${parts.join(', ')}.`, '&tab=connections#pco');
}

const PcoRef = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
// Review actions return to the dialog, on the tab they came from.
const reviewAt = (form: FormData) => `&review=${z.enum(['positions', 'people', 'schedule', 'writes', 'history']).catch('positions').parse(form.get('review'))}#pco`;

export async function mapPlanningCenterPosition(form: FormData) {
  const ext = PcoRef.parse(form.get('external_id'));
  const choice = text(form, 'role');
  if (!choice) goTab(form, 'err', 'Choose a role, or Leave out.', reviewAt(form));
  const role = choice === 'leave_out' ? null : Id.parse(choice);
  await act(form, (q, c) => q(`select map_planning_center_position($1, $2, $3)`, [c, ext, role]),
    role ? 'Position mapped. Its people now serve in that role.' : 'Position left out.', reviewAt(form));
}

export async function mapPlanningCenterCampus(form: FormData) {
  const ext = PcoRef.parse(form.get('external_id'));
  const choice = text(form, 'campus');
  if (!choice) goTab(form, 'err', 'Choose a campus, or Leave out.', reviewAt(form));
  const campus = choice === 'leave_out' ? null : Id.parse(choice);
  await act(form, (q, c) => q(`select map_planning_center_campus($1, $2, $3)`, [c, ext, campus]), campus ? 'Campus mapped.' : 'Campus left out.', reviewAt(form));
}

export async function setPlanningCenterTeam(form: FormData) {
  const ext = PcoRef.parse(form.get('external_id'));
  const target = text(form, 'team');
  const team = target && target !== 'new' && target !== 'none' ? Id.parse(target) : null;
  const ministry = target === 'new' ? Id.safeParse(form.get('ministry')).data ?? null : null;
  if (target === 'new' && !ministry) goTab(form, 'err', 'Choose the ministry for the new team.', reviewAt(form));
  await act(form, (q, c) => q(`select set_planning_center_team($1, $2, $3, $4, $5)`, [c, ext, team, ministry, text(form, 'name', 80)]),
    target === 'none' ? 'Default team removed. Positions keep their roles.' : 'Default team saved. Unmapped positions now use it.', reviewAt(form));
}

export async function leaveOutPlanningCenterTeam(form: FormData) {
  const ext = PcoRef.parse(form.get('external_id'));
  const out = form.get('out') === '1';
  await act(form, (q, c) => q(`select leave_out_planning_center_team($1, $2, $3)`, [c, ext, out]),
    out ? 'Team left out. Its people no longer show as serving from it.' : 'Team brought back.', reviewAt(form));
}

export async function relinkPlanningCenterPerson(form: FormData) {
  const ext = PcoRef.parse(form.get('external_id'));
  const target = text(form, 'person');
  if (target === 'leave_out') {
    return act(form, (q, c) => q(`select leave_out_planning_center_person($1, $2)`, [c, ext]), 'Left out. Later syncs won’t bring them in.', reviewAt(form));
  }
  const person = target && target !== 'new' ? Id.parse(target) : null;
  let merged = false;
  await act(form, async (q, c) => {
    const [r] = await q<{ r: { merged: boolean } }>(`select relink_planning_center_person($1, $2, $3) as r`, [c, ext, person]);
    merged = r.r.merged;
  }, () => person ? (merged ? 'Linked, and the duplicate was merged away.' : 'Linked.') : (merged ? 'Made a new person; the old record was archived.' : 'Made a new person and linked them.'), reviewAt(form));
}

// ── Important links (0032) ──────────────────────────────────────────────────────────────────────────────────
// Saving a background check link's words is the admin's named, dated approval of that safeguarding text.
export async function addLink(form: FormData) {
  const kind = z.enum(['background_check', 'other']).parse(form.get('kind'));
  const label = text(form, 'label', 80) || (kind === 'background_check' ? 'Background check' : '');
  const url = String(form.get('url') ?? '').trim();
  if (!/^https:\/\/\S+$/.test(url) || url.length > 500) goTab(form, 'err', 'The link needs to start with https:// and have no spaces.', '#links');
  if (!label) goTab(form, 'err', 'Give the link a name.', '#links');
  const note = kind === 'background_check' ? String(form.get('note') ?? '').trim().slice(0, 1200) || null : null;
  await act(form, (q, c) => q(`insert into church_links (church_id, kind, label, url, note, approved_by) values ($1, $2, $3, $4, $5, my_person_id($1))`,
    [c, kind, label, url, note]), kind === 'background_check' ? 'Background check link saved, with your approval of the wording.' : 'Link saved.', '#links');
}

export async function removeLink(form: FormData) {
  const id = Id.parse(form.get('link'));
  await act(form, (q, c) => q(`update church_links set removed_at = now() where id = $1 and church_id = $2 and removed_at is null`, [id, c]), 'Link removed.', '#links');
}

// ── Planning Center writes (MF-050) ─────────────────────────────────────────────────────────────────────────
export async function setPlanningCenterWrite(form: FormData) {
  const kind = z.enum(['workflow_cards', 'shadow_schedule']).parse(form.get('kind'));
  const on = form.get('on') === '1';
  await act(form, (q, c) => q(`select set_planning_center_write($1, $2, $3)`, [c, kind, on]),
    on ? (kind === 'workflow_cards' ? 'Workflow cards switched on.' : 'Shadow scheduling switched on.') : 'Switched off. Nothing new will be written.', reviewAt(form));
}

export async function linkPathwayWorkflow(form: FormData) {
  const pathway = Id.parse(form.get('pathway'));
  const wf = text(form, 'workflow');
  const workflow = wf && wf !== 'none' ? PcoRef.parse(wf) : null;
  // stage_<MissionForm stage key> = the Planning Center step the card sits on during that stage
  const map: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    if (!k.startsWith('stage_') || !v) continue;
    map[z.string().regex(/^[a-z0-9_-]{1,60}$/).parse(k.slice(6))] = PcoRef.parse(String(v));
  }
  await act(form, (q, c) => q(`select link_pathway_workflow($1, $2, $3, $4)`, [c, pathway, workflow, JSON.stringify(map)]),
    workflow ? 'Pathway linked. Anyone already on it gets their card.' : 'Pathway unlinked from Planning Center.', reviewAt(form));
}

export async function setShadowPosition(form: FormData) {
  const team = PcoRef.parse(form.get('external_id'));
  const position = text(form, 'position', 80);
  await act(form, (q, c) => q(`select set_planning_center_shadow_position($1, $2, $3)`, [c, team, position === 'none' ? null : position]),
    position && position !== 'none' ? 'Shadow position saved.' : 'Shadow position cleared.', reviewAt(form));
}

export async function decideOutboxItem(form: FormData) {
  const id = Id.parse(form.get('item'));
  const retry = form.get('retry') === '1';
  await act(form, async (q, c) => { await q(`select planning_center_outbox_decide($1, $2, $3)`, [c, id, retry]); },
    retry ? 'Queued again. It goes out next.' : 'Dropped.', reviewAt(form));
}

export async function notNowFromQueue(form: FormData) {
  const serving = Id.parse(form.get('serving'));
  await act(form, (q, c) => q(`insert into pathway_queue_decisions (church_id, serving_id, decision, decided_by)
    values ($1, $2, 'not_now', my_person_id($1))`, [c, serving]), 'Taken off the pathways queue.', '#queue');
}

// 0034: name the safeguarding lead (an admin, staff member or ministry leader), or nobody.
export async function setSafeguardingLead(form: FormData) {
  const raw = text(form, 'person');
  const person = raw ? Id.parse(raw) : null;
  await act(form, (q, c) => q(`select set_safeguarding_lead($1, $2)`, [c, person]),
    person ? 'Safeguarding lead saved.' : 'No safeguarding lead named.');
}
