'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withUser, type Query } from '@/lib/db';
import { requireSession } from '@/lib/session';

// Implementation center (MF-018). Each action says what the admin did; row-level security (church admins with a
// second factor) and the database's own checks decide whether it stands.
const Id = z.string().uuid();
const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const path = (slug: string) => `/setup?church=${slug}`;
const go = (slug: string, key: 'ok' | 'err', msg: string, anchor = '', open = ''): never =>
  redirect(`${path(slug)}${open ? `&open=${open}` : ''}&${key}=${encodeURIComponent(msg)}${anchor}`);
const text = (form: FormData, name: string, max = 200) => String(form.get(name) ?? '').trim().slice(0, max);

function plain(e: unknown): string {
  const code = (e as { code?: string })?.code; const m = e instanceof Error ? e.message : String(e);
  const w = m.match(/launch is waiting on: (.*)/); if (w) return `Launch is waiting on: ${w[1]}.`;
  if (m.includes('isn\'t in setup')) return 'This church has already launched.';
  if (code === '23505') return 'That already exists.';
  if (code === '23514') return 'That file type or size isn’t allowed. Use a PNG, JPG or WebP under 512 KB.';
  if (code === '42501' || m.includes('row-level security')) return 'Only a church admin with two-step sign-in can change setup.';
  return 'That didn’t save. Try again.';
}
// open: the ministry or team to show expanded afterwards, so the next step (add a team, add a role) is right there.
async function act(form: FormData, fn: (q: Query, church: string) => Promise<unknown>, ok: string, anchor = '', open: string | (() => string) = '') {
  const slug = Slug.parse(form.get('church'));
  const session = await requireSession();
  const back = form.get('open') ? Id.parse(form.get('open')) : '';
  try {
    await withUser(session, async (q) => {
      const [c] = await q<{ id: string }>(`select id from churches where slug = $1`, [slug]);
      if (!c) throw Object.assign(new Error('not allowed'), { code: '42501' });
      await fn(q, c.id);
    });
  } catch (e) { go(slug, 'err', plain(e), anchor, back); }
  go(slug, 'ok', ok, anchor, (typeof open === 'function' ? open() : open) || back);
}

export async function saveIdentity(form: FormData) {
  const name = text(form, 'name', 80); const display = text(form, 'displayName', 60); const mission = text(form, 'mission', 300);
  const primary = Hex.parse(form.get('primary')); const accent = form.get('accent') ? Hex.parse(form.get('accent')) : null;
  if (!name) go(Slug.parse(form.get('church')), 'err', 'Your church needs a name.', '#identity');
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
  if (!(file instanceof File) || !file.size) go(slug, 'err', 'Choose a logo file first.', '#identity');
  const f = file as File;
  const bytes = Buffer.from(await f.arrayBuffer());
  const magic = MIME[f.type];
  if (!magic || f.size > 524288 || !magic.every((b, i) => bytes[i] === b)) go(slug, 'err', 'Use a PNG, JPG or WebP logo under 512 KB.', '#identity');
  await act(form, (q, c) => q(
    `insert into church_logos (church_id, mime, bytes, uploaded_by) values ($1, $2, $3, my_person_id($1))
     on conflict (church_id) do update set mime = excluded.mime, bytes = excluded.bytes, uploaded_by = excluded.uploaded_by, at = clock_timestamp()`,
    [c, f.type, bytes]), 'Logo uploaded. Pick colours from it below.', '#identity');
}

export async function addThing(form: FormData) {
  const kind = z.enum(['campus', 'ministry', 'team', 'role']).parse(form.get('kind'));
  const name = text(form, 'name', 80);
  const parent = form.get('parent') ? Id.parse(form.get('parent')) : null;
  if (!name) go(Slug.parse(form.get('church')), 'err', 'Give it a name.', '#structure', parent ?? '');
  const campus = form.get('campus') ? Id.parse(form.get('campus')) : null;
  let created = '';
  await act(form, async (q, c) => {
    const one = async (sql: string, p: unknown[]) => { created = (await q<{ id: string }>(sql, p))[0].id; };
    if (kind === 'campus') return one(`insert into campuses (church_id, name) values ($1, $2) returning id`, [c, name]);
    if (kind === 'ministry') return one(`insert into ministries (church_id, name, safeguarding) values ($1, $2, $3) returning id`, [c, name, form.get('safeguarding') === 'on']);
    if (kind === 'team') return one(`insert into teams (church_id, ministry_id, campus_id, name) values ($1, $2, $3, $4) returning id`, [c, parent, campus, name]);
    return one(`insert into serving_roles (church_id, team_id, name) values ($1, $2, $3) returning id`, [c, parent, name]);
  }, kind === 'ministry' ? `Added ${name}. Now add its first team.` : kind === 'team' ? `Added ${name}. Now add the roles people serve in.` : `Added ${name}.`,
  '#structure', () => (kind === 'ministry' || kind === 'team' ? created : kind === 'role' ? parent ?? '' : ''));
}

// Rename (and for ministries, whether they work with children; for teams, which campus).
export async function updateThing(form: FormData) {
  const table = z.enum(['campuses', 'ministries', 'teams', 'serving_roles']).parse(form.get('table'));
  const id = Id.parse(form.get('id')); const name = text(form, 'name', 80);
  if (!name) go(Slug.parse(form.get('church')), 'err', 'It needs a name.', '#structure', form.get('open') ? String(form.get('open')) : '');
  await act(form, (q) => {
    if (table === 'ministries') return q(`update ministries set name = $2, safeguarding = $3 where id = $1`, [id, name, form.get('safeguarding') === 'on']);
    if (table === 'teams') return q(`update teams set name = $2, campus_id = $3 where id = $1`, [id, name, form.get('campus') ? Id.parse(form.get('campus')) : null]);
    return q(`update ${table} set name = $2 where id = $1`, [id, name]);
  }, 'Saved.', '#structure');
}

export async function archiveThing(form: FormData) {
  const table = z.enum(['campuses', 'ministries', 'teams', 'serving_roles', 'people']).parse(form.get('table'));
  const id = Id.parse(form.get('id'));
  await act(form, (q) => q(`update ${table} set archived_at = now() where id = $1`, [id]), 'Removed. Anyone who served there keeps their history.', table === 'people' ? '#people' : '#structure');
}

export async function addPerson(form: FormData) {
  const name = text(form, 'name', 80); const email = text(form, 'email', 200).toLowerCase();
  if (!name) go(Slug.parse(form.get('church')), 'err', 'Give the person a name.', '#people');
  await act(form, (q, c) => q(`insert into people (church_id, display_name, email) values ($1, $2, nullif($3, ''))`, [c, name, email]), `Added ${name}. Give them a role below.`, '#people');
}

export async function grantRole(form: FormData) {
  const person = Id.parse(form.get('person'));
  const role = z.enum(['church_admin', 'staff', 'ministry_leader', 'mentor', 'volunteer']).parse(form.get('role'));
  const ministry = form.get('ministry') ? Id.parse(form.get('ministry')) : null;
  if ((role === 'ministry_leader' || role === 'mentor') && !ministry) go(Slug.parse(form.get('church')), 'err', 'Leaders and mentors belong to a ministry. Choose one.', '#people');
  await act(form, (q, c) => q(`insert into church_memberships (church_id, person_id, role, ministry_id) values ($1, $2, $3, $4)`, [c, person, role, ministry]), 'Role given.', '#people');
}

export async function revokeRole(form: FormData) {
  const id = Id.parse(form.get('membership'));
  await act(form, (q) => q(`update church_memberships set revoked_at = now() where id = $1`, [id]), 'Role removed. The record of it stays.', '#people');
}

export async function launch(form: FormData) {
  await act(form, (q, c) => q(`select launch_church($1)`, [c]), 'Launched. Your volunteers can start.');
}
