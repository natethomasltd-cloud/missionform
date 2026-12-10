'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withUser } from '@/lib/db';
import { requireSession } from '@/lib/session';
import { myJourneys, nextStepFor } from '@/lib/journey';

// The volunteer's own actions (MF-016). Each says what the person did; the database decides whether it's theirs to do.
const Id = z.string().uuid();
const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const Key = z.string().regex(/^[a-z0-9_]{1,60}$/);
const home = (slug: string, journey?: string) => `/?church=${slug}&view=volunteer${journey ? `&journey=${journey}` : ''}`;
const stepPath = (slug: string, e: string, k: string) => `/journey/${e}?church=${slug}&step=${k}`;
const go = (path: string, key: 'ok' | 'err', msg: string): never => redirect(`${path}&${key}=${encodeURIComponent(msg)}`);

function plain(e: unknown): string {
  const code = (e as { code?: string })?.code; const m = e instanceof Error ? e.message : String(e);
  if (m.includes('say yes')) return 'Say yes to the invitation first, then you can start.';
  if (m.includes('isn\'t available yet')) return 'That step opens once you’ve finished what comes before it.';
  if (m.includes('already done')) return 'That step is already done.';
  if (m.includes('only their mentor') || m.includes('only a leader')) return 'This one is marked done with your mentor or leader, not on your own.';
  if (m.startsWith('Before you start, fill out the background check') || m.startsWith('Your background check hasn’t cleared')) return m;
  if (code === '42501') return 'That isn’t yours to change.';
  return 'That didn’t save. Try again in a moment.';
}

export async function respond(form: FormData) {
  const slug = Slug.parse(form.get('church')); const e = Id.parse(form.get('enrollment'));
  const response = z.enum(['accepted', 'declined', 'stepped_back']).parse(form.get('response'));
  const session = await requireSession();
  try {
    await withUser(session, (q) => q(
      `insert into enrollment_responses (church_id, enrollment_id, response, responded_by)
       select church_id, id, $2, my_person_id(church_id) from enrollments where id = $1`, [e, response]));
  } catch (err) { go(home(slug, e), 'err', plain(err)); }
  go(home(slug, e), 'ok', response === 'accepted' ? 'You’re in. Start whenever you’re ready; there’s no rush.'
    : response === 'declined' ? 'Thanks for letting us know. Your leader will hear it kindly, and can ask again another time.'
    : 'You’ve stepped back. Everything you’ve done is kept if you come back.');
}

// Mark a step done, keeping a reflection with it if one was written.
// Mark a step done, then carry on: to the next step they can do themselves, or back to the pathway when the next
// one is someone else's (a mentor meeting, a leader conversation) or the pathway is finished.
async function complete(form: FormData, then: 'continue' | 'pathway') {
  const slug = Slug.parse(form.get('church')); const e = Id.parse(form.get('enrollment'));
  const source = Id.parse(form.get('source')); const key = Key.parse(form.get('step'));
  const words = String(form.get('reflection') ?? '').trim().slice(0, 4000);
  const session = await requireSession();
  let churchId = '';
  try {
    await withUser(session, async (q) => {
      if (words) await q(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by)
                          select church_id, id, $2, $3, my_person_id(church_id) from enrollments where id = $1`, [source, key, words]);
      const [r] = await q<{ church_id: string }>(`insert into activity_events (church_id, enrollment_id, activity_key, kind, recorded_by)
               select church_id, id, $2, 'completed', my_person_id(church_id) from enrollments where id = $1 returning church_id`, [source, key]);
      churchId = r.church_id;
    });
  } catch (err) { go(stepPath(slug, e, key), 'err', plain(err)); }
  if (then === 'continue') {
    const j = (await myJourneys(session, churchId)).journeys.find((x) => x.id === e);
    const next = j ? nextStepFor(j.steps) : null;
    if (next && next.recorder === 'self') go(stepPath(slug, e, next.activity_key), 'ok', 'Done. Here’s the next one.');
  }
  go(home(slug, e), 'ok', 'Done. Nice work.');
}
export async function completeStep(form: FormData) { await complete(form, 'continue'); }
export async function completeAndReturn(form: FormData) { await complete(form, 'pathway'); }

export async function saveReflection(form: FormData) {
  const slug = Slug.parse(form.get('church')); const e = Id.parse(form.get('enrollment'));
  const source = Id.parse(form.get('source')); const key = Key.parse(form.get('step'));
  const words = String(form.get('reflection') ?? '').trim().slice(0, 4000);
  if (!words) go(stepPath(slug, e, key), 'err', 'Write a few words first.');
  const session = await requireSession();
  try {
    await withUser(session, (q) => q(`insert into reflections (church_id, enrollment_id, activity_key, body, written_by)
      select church_id, id, $2, $3, my_person_id(church_id) from enrollments where id = $1`, [source, key, words]));
  } catch (err) { go(stepPath(slug, e, key), 'err', plain(err)); }
  go(stepPath(slug, e, key), 'ok', 'Saved. Your mentor can read it.');
}

// "I've filled it out" (0032): the person's own word; clearance still comes from Planning Center.
export async function backgroundCheckSubmitted(form: FormData) {
  const slug = Slug.parse(form.get('church')); const e = Id.parse(form.get('enrollment'));
  const session = await requireSession();
  try {
    await withUser(session, (q) => q(`insert into background_check_submissions (church_id, person_id)
      select church_id, my_person_id(church_id) from enrollments where id = $1`, [e]));
  } catch (err) { go(home(slug, e), 'err', plain(err)); }
  go(home(slug, e), 'ok', 'Thank you. You can start now. Your shadow Sunday opens once your check clears.');
}

export async function requestShadow(form: FormData) {
  const slug = Slug.parse(form.get('church')); const e = Id.parse(form.get('enrollment')); const key = Key.parse(form.get('step'));
  const sunday = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(form.get('sunday'));
  const session = await requireSession();
  try {
    await withUser(session, (q) => q(`insert into shadow_plans (church_id, enrollment_id, sunday, status, by_person)
      select church_id, id, $2::date, 'requested', my_person_id(church_id) from enrollments where id = $1`, [e, sunday]));
  } catch (err) { go(stepPath(slug, e, key), 'err', plain(err)); }
  go(stepPath(slug, e, key), 'ok', 'Sent to your mentor. You’ll see it here once they confirm.');
}
