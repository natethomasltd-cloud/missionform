'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withUser } from '@/lib/db';
import { requireSession } from '@/lib/session';

// Each action only states the request; the engine (0009) and row-level security decide whether it's allowed.
const Id = z.string().uuid();
const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const view = (slug: string, v: string) => `/?church=${slug}&view=${v}`;
const go = (path: string, key: 'ok' | 'err', msg: string, anchor = ''): never => redirect(`${path}&${key}=${encodeURIComponent(msg)}${anchor}`);

function plain(e: unknown): string {
  const code = (e as { code?: string })?.code; const m = e instanceof Error ? e.message : String(e);
  if (code === '42501') return 'You don’t have permission to do that here.';
  for (const s of ['adopt the', 'choose the serving role', 'publish your church-wide foundations', 'haven\'t been adopted', 'only a draft can be published',
    'must be unique', 'only require steps', 'aren\'t this church\'s', 'only a published pathway', 'isn\'t available yet', 'already done',
    'only their mentor or a leader', 'only a leader', 'only the person on this pathway'])
    if (m.includes(s)) return m.charAt(0).toUpperCase() + m.slice(1) + (m.endsWith('.') ? '' : '.');
  if (code === '23505') return 'That person is already on this pathway.';
  return 'That didn’t save. Try again, and if it keeps happening, tell your church admin.';
}
async function run(path: string, fn: Parameters<typeof withUser>[1]) {
  const session = await requireSession();
  try { await withUser(session, fn); } catch (e) { go(path, 'err', plain(e)); }
}

export async function buildPathway(form: FormData) {
  const slug = Slug.parse(form.get('church')); const template = Id.parse(form.get('template'));
  const role = form.get('role') ? Id.parse(form.get('role')) : null;
  await run(view(slug, 'admin'), (q) => q(`select build_pathway_from_template((select id from churches where slug = $1), $2, $3)`, [slug, template, role]));
  go(view(slug, 'admin'), 'ok', 'Draft pathway built. Check its stages, then publish it.', '#pathways');
}

export async function publishPathway(form: FormData) {
  const slug = Slug.parse(form.get('church')); const version = Id.parse(form.get('version'));
  await run(view(slug, 'admin'), (q) => q(`select publish_pathway_version($1)`, [version]));
  go(view(slug, 'admin'), 'ok', 'Published. Leaders can now put people on it.', '#pathways');
}

export async function enrollPerson(form: FormData) {
  const slug = Slug.parse(form.get('church')); const version = Id.parse(form.get('version')); const person = Id.parse(form.get('person'));
  const mentor = form.get('mentor') ? Id.parse(form.get('mentor')) : null;
  await run(view(slug, 'leader'), (q) => q(`select enroll($1, $2, $3)`, [version, person, mentor]));
  go(view(slug, 'leader'), 'ok', 'Added to the pathway. Their foundations come first.', '#people');
}

export async function markDone(form: FormData) {
  const slug = Slug.parse(form.get('church')); const enrollment = Id.parse(form.get('enrollment'));
  const key = z.string().regex(/^[a-z0-9_]{1,60}$/).parse(form.get('activity'));
  await run(view(slug, 'volunteer'), (q) => q(
    `insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by)
     select e.church_id, e.id, $2, 'completed', my_person_id(e.church_id) from enrollments e where e.id = $1`, [enrollment, key]));
  go(view(slug, 'volunteer'), 'ok', 'Marked done.');
}
