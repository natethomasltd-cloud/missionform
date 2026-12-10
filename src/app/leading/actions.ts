'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withUser, type Query } from '@/lib/db';
import { requireSession } from '@/lib/session';
import { after } from 'next/server';
import { workPlanningCenterOutbox } from '@/lib/pco-writes';

// Mentor and leader actions (MF-017). Each states what the person did; the database decides whether it was theirs to do.
const Id = z.string().uuid();
const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const back = (form: FormData) => {
  const slug = Slug.parse(form.get('church')); const view = z.enum(['mentor', 'leader', 'volunteer', 'admin']).parse(form.get('view'));
  const ministry = form.get('ministry') ? `&ministry=${Id.parse(form.get('ministry'))}` : '';
  return { slug, path: `/?church=${slug}&view=${view}${ministry}` };
};
const go = (path: string, key: 'ok' | 'err', msg: string, anchor = ''): never => redirect(`${path}&${key}=${encodeURIComponent(msg)}${anchor}`);
const text = (form: FormData, name: string, max = 4000) => String(form.get(name) ?? '').trim().slice(0, max);

function plain(e: unknown): string {
  const code = (e as { code?: string })?.code; const m = e instanceof Error ? e.message : String(e);
  const s = m.match(/safeguarding isn't complete yet: (.*)/);
  if (s) return `Safeguarding isn’t complete yet (${s[1]}). Ready can wait; you can record “not yet” with a note.`;
  if (m.includes('first Sunday comes after')) return 'The first Sunday opens once a leader confirms they’re ready.';
  if (m.includes('one ministry per invitation')) return 'Invite to one ministry’s pathways at a time.';
  if (code === '23505' && /enrollments/.test((e as { constraint?: string })?.constraint ?? m)) return 'They’re already on one of those pathways.';
  if (code === '23505') return 'That’s already recorded.';
  if (code === '42501' || m.includes('row-level security')) return 'That isn’t yours to do here.';
  return 'That didn’t save. Try again, and if it keeps happening, tell your church admin.';
}
async function act(form: FormData, fn: (q: Query) => Promise<unknown>, ok: string, anchor = '') {
  const { path } = back(form);
  const session = await requireSession();
  try { await withUser(session, fn); } catch (e) { go(path, 'err', plain(e), anchor); }
  // Planning Center writes the change queued (MF-050) go out after the response, so nobody waits on them.
  const slug = String(form.get('church') ?? '');
  after(async () => {
    const [c] = await withUser(session, (q) => q<{ id: string }>(`select id from churches where slug = $1`, [slug])).catch(() => []);
    if (c) await workPlanningCenterOutbox(session, c.id);
  });
  go(path, 'ok', ok, anchor);
}

export async function invite(form: FormData) {
  // One person, one or more pathways in one ministry, one mentor, one personal word: an invitation per pathway.
  const versions = [...new Set(form.getAll('version').map((v) => Id.parse(v)))];
  const person = Id.parse(form.get('person'));
  const mentor = form.get('mentor') ? Id.parse(form.get('mentor')) : null; const words = text(form, 'message');
  if (!versions.length) go(back(form).path, 'err', 'Choose at least one pathway.');
  await act(form, async (q) => {
    const [{ n }] = await q<{ n: number }>(`select count(distinct pathway_version_ministry(v))::int as n from unnest($1::uuid[]) v`, [versions]);
    if (n > 1) throw new Error('one ministry per invitation');
    for (const version of versions) {
      const [{ e }] = await q<{ e: string }>(`select enroll($1, $2, $3) as e`, [version, person, mentor]);
      if (words) await q(`insert into journey_notes (church_id, enrollment_id, kind, body, written_by) select church_id, id, 'invitation', $2, my_person_id(church_id) from enrollments where id = $1`, [e, words]);
    }
  }, versions.length > 1 ? `Invitations sent for ${versions.length} pathways. They’ll see them next time they open MissionForm.` : 'Invitation sent. They’ll see it next time they open MissionForm.', '#invite');
}

export async function writeFeedback(form: FormData) {
  const e = Id.parse(form.get('enrollment')); const words = text(form, 'body');
  if (!words) go(back(form).path, 'err', 'Write a few words first.');
  await act(form, (q) => q(`insert into journey_notes (church_id, enrollment_id, kind, body, suggests_conversation, written_by)
    select church_id, id, 'feedback', $2, $3, my_person_id(church_id) from enrollments where id = $1`, [e, words, form.get('suggest') === 'on']), 'Feedback saved.');
}

export async function writeEncouragement(form: FormData) {
  const e = Id.parse(form.get('enrollment')); const words = text(form, 'body');
  if (!words) go(back(form).path, 'err', 'Write a few words first.');
  await act(form, (q) => q(`insert into journey_notes (church_id, enrollment_id, kind, body, written_by)
    select church_id, id, 'encouragement', $2, my_person_id(church_id) from enrollments where id = $1`, [e, words]), 'Note saved. They’ll see it on their journey.');
}

export async function recordConversation(form: FormData) {
  const e = Id.parse(form.get('enrollment')); const decision = z.enum(['ready', 'not_yet']).parse(form.get('decision'));
  await act(form, (q) => q(`insert into readiness_confirmations (church_id, enrollment_id, confirmed_by, decision, note)
    select church_id, id, my_person_id(church_id), $2, nullif($3, '') from enrollments where id = $1`, [e, decision, text(form, 'note')]),
    decision === 'ready' ? 'Recorded: ready for a first Sunday. Their journey shows it.' : 'Recorded: not yet. Your note is with their mentor.');
}

export async function markSafeguarding(form: FormData) {
  const person = Id.parse(form.get('person')); const item = z.enum(['policy_signed', 'training']).parse(form.get('item'));
  await act(form, (q) => q(`insert into safeguarding_records (church_id, person_id, item, status, source, recorded_by)
    select church_id, id, $2, 'complete', 'leader', my_person_id(church_id) from people where id = $1`, [person, item]), 'Recorded with your name and today’s date.', '#safeguarding');
}

export async function changeMentor(form: FormData) {
  const e = Id.parse(form.get('enrollment')); const mentor = form.get('mentor') ? Id.parse(form.get('mentor')) : null;
  await act(form, (q) => q(`update enrollments set mentor_person_id = $2 where id = $1`, [e, mentor]), 'Mentor updated.', '#mentors');
}

export async function publishUpdate(form: FormData) {
  const ministry = Id.parse(form.get('for')); const title = text(form, 'title', 200);
  const record = form.get('record') ? Id.parse(form.get('record')) : null;
  if (!title) go(back(form).path, 'err', 'Say what changed first.', '#updates');
  await act(form, (q) => q(`insert into procedure_updates (church_id, ministry_id, title, body, published_by, record_id)
    select church_id, id, $2, nullif($3, ''), my_person_id(church_id), $4 from ministries where id = $1`, [ministry, title, text(form, 'body'), record]),
    'Published to everyone serving there.', '#updates');
}

export async function acknowledgeUpdate(form: FormData) {
  const u = Id.parse(form.get('update'));
  await act(form, (q) => q(`insert into update_acknowledgments (church_id, update_id, person_id)
    select church_id, id, my_person_id(church_id) from procedure_updates where id = $1`, [u]), 'Thanks. Your leader can see you’ve read it.');
}

export async function setNoteReaders(form: FormData) {
  const slug = Slug.parse(form.get('church'));
  const readers = ['volunteer', 'mentor', 'ministry_leader', 'staff', 'church_admin'].filter((r) => form.get(r) === 'on');
  await act(form, (q) => q(`update churches set note_readers = $2 where slug = $1`, [slug, readers]), 'Saved. Mentor feedback now reaches the people you chose.', '#notes');
}

export async function answerShadow(form: FormData) {
  const e = Id.parse(form.get('enrollment')); const answer = z.enum(['confirmed', 'declined']).parse(form.get('answer'));
  await act(form, (q) => q(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person)
    select church_id, id, requested_sunday(id), $2, my_person_id(church_id) from enrollments where id = $1`, [e, answer]),
    answer === 'confirmed' ? 'Confirmed. It’s on their journey.' : 'Asked for another Sunday. They’ll see that on their journey.');
}
