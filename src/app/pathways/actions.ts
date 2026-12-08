'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withUser } from '@/lib/db';
import { requireSession } from '@/lib/session';
import type { Definition } from '@/lib/pathways';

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
    'only their mentor or a leader', 'only a leader', 'only the person on this pathway', 'needs a title', 'only a draft can be edited',
    'can only move', 'isn\'t on that version', 'can\'t be copied', 'already has a pathway', 'is archived', 'a step can only require', 'isn’t in this'])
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

// ── Pathway studio (MF-015): every edit lands on the pathway's draft version ─
const studioPath = (slug: string, id: string) => `/pathways/${id}?church=${slug}`;
const Key = z.string().regex(/^[a-z0-9_]{1,60}$/);
const KINDS = ['lesson', 'reflect', 'mentor', 'shadow', 'convo', 'first', 'refresh', 'lead', 'welcome', 'custom'] as const;
const slugKey = (title: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'step'}_${Math.random().toString(36).slice(2, 6)}`;

// After an edit, drop any "requires" that no longer points at a step earlier in the pathway.
function tidy(def: Definition): Definition {
  const seen = new Set<string>();
  for (const st of def.stages) {
    for (const a of st.activities) {
      if (a.requires) { a.requires = a.requires.filter((r) => seen.has(r)); if (!a.requires.length) delete a.requires; }
    }
    for (const a of st.activities) seen.add(a.key);
  }
  return def;
}

function titleOf(form: FormData): string {
  const t = String(form.get('title') ?? '').trim().slice(0, 120);
  if (!t) go(studioPath(Slug.parse(form.get('church')), Id.parse(form.get('pathway'))), 'err', 'Every step needs a title.', '#steps');
  return t;
}

async function edit(form: FormData, change: (def: Definition) => void, ok: string) {
  const slug = Slug.parse(form.get('church')); const pathway = Id.parse(form.get('pathway'));
  const path = studioPath(slug, pathway);
  await run(path, async (q) => {
    const [{ d }] = await q<{ d: string }>(`select pathway_draft($1) as d`, [pathway]);
    const [{ definition }] = await q<{ definition: Definition }>(`select definition from pathway_versions where id = $1`, [d]);
    change(definition);
    await q(`select save_pathway_draft($1, $2)`, [d, tidy(definition)]);
  });
  go(path, 'ok', ok, '#steps');
}
const where = (def: Definition, key: string) => {
  for (const [si, st] of def.stages.entries()) { const ai = st.activities.findIndex((a) => a.key === key); if (ai >= 0) return [si, ai] as const; }
  throw new Error('That step isn’t in this pathway any more.');
};

export async function startDraft(form: FormData) {
  await edit(form, () => {}, 'Draft opened. People keep the published version until you publish this one.');
}

export async function addStep(form: FormData) {
  const stage = z.string().min(1).parse(form.get('stage'));
  const title = titleOf(form);
  const kind = z.enum(KINDS).parse(form.get('kind'));
  const record = form.get('record') ? Id.parse(form.get('record')) : undefined;
  await edit(form, (def) => {
    const st = def.stages.find((s) => s.key === stage); if (!st) throw new Error('That stage isn’t in this pathway.');
    st.activities.push({ key: slugKey(title), kind, title, ...(record ? { record } : {}) });
  }, `Added “${title}”.`);
}

export async function updateStep(form: FormData) {
  const key = Key.parse(form.get('key'));
  const title = titleOf(form);
  const kind = z.enum(KINDS).parse(form.get('kind'));
  const record = form.get('record') ? Id.parse(form.get('record')) : undefined;
  await edit(form, (def) => {
    const [si, ai] = where(def, key); const a = def.stages[si].activities[ai];
    a.title = title; a.kind = kind; if (record) a.record = record; else delete a.record;
  }, 'Step saved.');
}

export async function removeStep(form: FormData) {
  const key = Key.parse(form.get('key'));
  await edit(form, (def) => { const [si, ai] = where(def, key); def.stages[si].activities.splice(ai, 1); }, 'Step removed from the draft.');
}

export async function moveStep(form: FormData) {
  const key = Key.parse(form.get('key')); const dir = z.enum(['up', 'down']).parse(form.get('dir'));
  await edit(form, (def) => {
    const [si, ai] = where(def, key); const list = def.stages[si].activities; const step = list[ai];
    if (dir === 'up' && ai > 0) [list[ai - 1], list[ai]] = [step, list[ai - 1]];
    else if (dir === 'down' && ai < list.length - 1) [list[ai + 1], list[ai]] = [step, list[ai + 1]];
    else if (dir === 'up' && si > 0) { list.splice(ai, 1); def.stages[si - 1].activities.push(step); }
    else if (dir === 'down' && si < def.stages.length - 1) { list.splice(ai, 1); def.stages[si + 1].activities.unshift(step); }
  }, 'Moved.');
}

export async function publishFromStudio(form: FormData) {
  const slug = Slug.parse(form.get('church')); const pathway = Id.parse(form.get('pathway')); const version = Id.parse(form.get('version'));
  await run(studioPath(slug, pathway), (q) => q(`select publish_pathway_version($1)`, [version]));
  go(studioPath(slug, pathway), 'ok', 'Published. People who start from now on get this version; people already on the pathway keep theirs.');
}

export async function moveEveryone(form: FormData) {
  const slug = Slug.parse(form.get('church')); const pathway = Id.parse(form.get('pathway'));
  const from = Id.parse(form.get('from')); const to = Id.parse(form.get('to'));
  let n = 0;
  await run(studioPath(slug, pathway), async (q) => { const [r] = await q<{ n: number }>(`select move_everyone($1, $2) as n`, [from, to]); n = r.n; });
  go(studioPath(slug, pathway), 'ok', n ? `Moved ${n} ${n === 1 ? 'person' : 'people'}. Everything they’d already done still counts, and the move is recorded.` : 'Nobody was on that version.');
}

export async function duplicatePathway(form: FormData) {
  const slug = Slug.parse(form.get('church')); const pathway = Id.parse(form.get('pathway')); const role = Id.parse(form.get('role'));
  const name = z.string().trim().max(80).parse(form.get('name') ?? '');
  let copy = '';
  await run(studioPath(slug, pathway), async (q) => { const [r] = await q<{ id: string }>(`select duplicate_pathway($1, $2, $3) as id`, [pathway, role, name]); copy = r.id; });
  go(studioPath(slug, copy), 'ok', 'Copied as a draft for the new role. Change what’s different, then publish.');
}

export async function setPathwayArchived(form: FormData) {
  const slug = Slug.parse(form.get('church')); const pathway = Id.parse(form.get('pathway')); const archive = form.get('archive') === '1';
  await run(studioPath(slug, pathway), (q) => q(`update pathways set archived_at = ${archive ? 'now()' : 'null'} where id = $1`, [pathway]));
  go(studioPath(slug, pathway), 'ok', archive ? 'Archived. Nobody new can join; people already on it keep their journey.' : 'Restored.');
}
