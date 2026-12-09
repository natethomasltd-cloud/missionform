'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { withUser } from '@/lib/db';
import { requireSession } from '@/lib/session';
import { plainKnowledgeError } from '@/lib/knowledge-errors';

// Server actions only describe what the person asked for. Whether they may do it is decided by row-level
// security and the workflow trigger in the database; a refusal comes back as an error and is shown plainly.

const Id = z.string().uuid();
const Slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const where = (slug: string, record?: string) => (record ? `/knowledge/${record}?church=${slug}` : `/?church=${slug}&view=admin`);
const back = (path: string, err: string): never => redirect(`${path}${path.includes('?') ? '&' : '?'}err=${encodeURIComponent(err)}`);

async function run(path: string, fn: Parameters<typeof withUser>[1]) {
  const session = await requireSession();
  try { await withUser(session, fn); } catch (e) { back(path, plainKnowledgeError(e)); }
}

export async function createRecord(form: FormData) {
  const slug = Slug.parse(form.get('church'));
  const title = String(form.get('title') ?? '').trim();
  const category = z.enum(['belief', 'culture', 'operational', 'safeguarding', 'emergency', 'reference']).parse(form.get('category'));
  const ministry = form.get('ministry') ? Id.parse(form.get('ministry')) : null;
  if (!title) back(where(slug), 'Give the document a title.');
  let id = '';
  await run(where(slug), async (q) => {
    const [c] = await q<{ id: string }>('select id from churches where slug = $1', [slug]);
    const [rec] = await q<{ id: string }>(
      `insert into knowledge_records (church_id, ministry_id, owner_person_id, category, title, review_every, next_review_on)
       values ($1, $2, my_person_id($1), $3, $4, '1 year', current_date + 365) returning id`, [c.id, ministry, category, title]);
    await q(`insert into knowledge_revisions (church_id, record_id, revision, body, origin, created_by) values ($1, $2, 1, '{"text":""}', 'authored', my_person_id($1))`, [c.id, rec.id]);
    id = rec.id;
  });
  redirect(where(slug, id));
}

export async function newRevision(form: FormData) {
  const slug = Slug.parse(form.get('church')); const record = Id.parse(form.get('record'));
  await run(where(slug, record), (q) => q(
    `insert into knowledge_revisions (church_id, record_id, revision, body, origin, created_by)
     select r.church_id, r.record_id, r.revision + 1, r.body, 'authored', my_person_id(r.church_id)
       from knowledge_revisions r where r.record_id = $1 order by r.revision desc limit 1`, [record]));
  revalidatePath('/knowledge'); redirect(where(slug, record));
}

export async function saveDraft(form: FormData) {
  const slug = Slug.parse(form.get('church')); const record = Id.parse(form.get('record')); const revision = Id.parse(form.get('revision'));
  const text = String(form.get('text') ?? '').slice(0, 50_000);
  const isLessonForm = form.get('kind') === 'lesson';
  const field = (n: string) => String(form.get(n) ?? '').trim().slice(0, 5_000);
  const effective = form.get('effective_on') ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(form.get('effective_on')) : null;
  const submit = form.get('intent') === 'submit';
  await run(where(slug, record), async (q) => {
    if (isLessonForm) {
      // Keep the lesson's structure. The scenario isn't edited here; it carries over from the revision being revised.
      const how = field('how').split('\n').map((l) => l.trim()).filter(Boolean);
      await q(`update knowledge_revisions set body = body || jsonb_build_object('why', $2::text, 'heart', $3::text, 'how', $4::jsonb, 'practice', $5::text, 'reflect', $6::text), effective_on = $7 where id = $1`,
        [revision, field('why'), field('heart'), JSON.stringify(how), field('practice'), field('reflect'), effective]);
    } else {
      await q(`update knowledge_revisions set body = jsonb_build_object('text', $2::text), effective_on = $3 where id = $1`, [revision, text, effective]);
    }
    if (submit) await q(`update knowledge_revisions set status = 'in_review' where id = $1`, [revision]);
  });
  redirect(`${where(slug, record)}&ok=${encodeURIComponent(submit ? 'Sent for review.' : 'Draft saved.')}`);
}

export async function decide(form: FormData) {
  const slug = Slug.parse(form.get('church')); const record = Id.parse(form.get('record')); const revision = Id.parse(form.get('revision'));
  const decision = z.enum(['approved', 'rejected', 'draft']).parse(form.get('decision'));
  const note = String(form.get('note') ?? '').trim().slice(0, 2000) || null;
  if (decision === 'rejected' && !note) back(where(slug, record), 'Say what needs to change, so the author knows what to fix.');
  await run(where(slug, record), (q) => decision === 'approved'
    ? q(`update knowledge_revisions set status = 'approved', approved_by = my_person_id(church_id), decision_note = $2 where id = $1`, [revision, note])
    : decision === 'rejected'
      ? q(`update knowledge_revisions set status = 'rejected', decision_note = $2 where id = $1`, [revision, note])
      : q(`update knowledge_revisions set status = 'draft' where id = $1`, [revision]));
  const ok = { approved: 'Approved. Volunteers see it from its effective date.', rejected: 'Sent back with your note.', draft: 'Withdrawn to draft.' }[decision];
  redirect(`${where(slug, record)}&ok=${encodeURIComponent(ok)}`);
}

export async function setArchived(form: FormData) {
  const slug = Slug.parse(form.get('church')); const record = Id.parse(form.get('record'));
  const archive = form.get('archive') === 'yes';
  await run(where(slug, record), (q) => q(`update knowledge_records set archived_at = ${archive ? 'now()' : 'null'} where id = $1`, [record]));
  redirect(`${where(slug, record)}&ok=${encodeURIComponent(archive ? 'Archived. Volunteers no longer see it.' : 'Restored.')}`);
}

// F-07: church admins name and revoke approvers. Row-level security enforces admin + second factor.
export async function nameApprover(form: FormData) {
  const slug = Slug.parse(form.get('church'));
  const category = z.enum(['belief', 'culture', 'operational', 'safeguarding', 'emergency', 'reference']).parse(form.get('category'));
  const person = Id.parse(form.get('person'));
  const ministry = form.get('ministry') ? Id.parse(form.get('ministry')) : null;
  await run(where(slug), (q) => q(
    `insert into knowledge_approvers (church_id, category, person_id, ministry_id, granted_by)
     select c.id, $2, $3, $4, my_person_id(c.id) from churches c where c.slug = $1`, [slug, category, person, ministry]));
  redirect(`${where(slug)}&ok=${encodeURIComponent('Approver named.')}#approvers`);
}

export async function revokeApprover(form: FormData) {
  const slug = Slug.parse(form.get('church')); const id = Id.parse(form.get('approver'));
  await run(where(slug), (q) => q(`update knowledge_approvers set revoked_at = now() where id = $1`, [id]));
  redirect(`${where(slug)}&ok=${encodeURIComponent('Approver removed.')}#approvers`);
}

// MF-012: adopt a master starter template. adopt_template() checks the role; documents arrive in review.
export async function adoptTemplate(form: FormData) {
  const slug = Slug.parse(form.get('church')); const version = Id.parse(form.get('version'));
  const ministry = form.get('ministry') ? Id.parse(form.get('ministry')) : null;
  let made = 0;
  await run(where(slug), async (q) => {
    const [r] = await q<{ made: number }>(`select adopt_template($2, (select id from churches where slug = $1), $3) as made`, [slug, version, ministry]);
    made = r.made;
  });
  const msg = made ? `Adopted. ${made} ${made === 1 ? 'document is' : 'documents are'} now waiting for your named approvers.` : 'Already adopted. Nothing new to add.';
  redirect(`${where(slug)}&ok=${encodeURIComponent(msg)}#templates`);
}

// MF-D-30: approve everything waiting for the signed-in approver at once. approve_all() decides each revision
// through the same workflow and named-approver checks as the Approve button, so each carries their name.
export async function approveAll(form: FormData) {
  const slug = Slug.parse(form.get('church'));
  const sensitive = form.get('sensitive') === 'on'; const blanks = form.get('blanks') === 'on';
  let rows: { outcome: string }[] = [];
  await run(where(slug), async (q) => {
    rows = await q<{ outcome: string }>(`select outcome from approve_all((select id from churches where slug = $1), $2, $3)`, [slug, sensitive, blanks]);
  });
  const n = (o: string) => rows.filter((r) => r.outcome === o).length;
  const approved = n('approved'); const left = n('needs_own_review') + n('has_blanks') + n('refused');
  const msg = approved
    ? `Approved ${approved} ${approved === 1 ? 'document' : 'documents'} in your name.${left ? ` ${left} left for their own review.` : ''}`
    : 'Nothing approved. Tick a box to include the ones held back, or open each one to review it.';
  redirect(`${where(slug)}&ok=${encodeURIComponent(msg)}#library`);
}

// MF-D-30: include a document in every pathway (the church-wide foundations) or every pathway of a ministry, at a
// stage. Matching pathways get it now: a new published version, or their open draft. People stay on their version.
export async function includeEverywhere(form: FormData) {
  const slug = Slug.parse(form.get('church')); const record = Id.parse(form.get('record'));
  const [scope, stage] = String(form.get('where') ?? '').split('|');
  const ministry = scope === 'church' ? null : Id.parse(scope);
  const stageKey = z.string().regex(/^[a-z0-9_]{1,40}$/).parse(stage);
  let out: { pathway: string; outcome: string; version: number }[] = [];
  await run(where(slug, record), async (q) => {
    const [r] = await q<{ id: string }>(
      `insert into pathway_includes (church_id, record_id, ministry_id, stage_key, added_by)
       select k.church_id, k.id, $2, $3, my_person_id(k.church_id) from knowledge_records k where k.id = $1 returning id`, [record, ministry, stageKey]);
    out = await q(`select pathway, outcome, version from apply_pathway_include($1)`, [r.id]);
  });
  const said = (o: string) => out.filter((r) => r.outcome === o).map((r) => (o === 'published' ? `${r.pathway} (version ${r.version})` : r.pathway));
  const parts = [
    said('published').length && `Published in ${said('published').join(', ')}.`,
    said('draft').length && `Added to the open draft of ${said('draft').join(', ')}: publish it from the pathway studio.`,
    said('already').length && `${said('already').join(', ')} already ${said('already').length === 1 ? 'teaches' : 'teach'} it.`,
  ].filter(Boolean);
  const msg = `Included. ${parts.join(' ') || 'No pathways yet: it will be added to each one as it is built.'}${said('published').length ? ' People already on a pathway stay on their version until you move everyone in the studio.' : ''}`;
  redirect(`${where(slug, record)}&ok=${encodeURIComponent(msg)}#include`);
}

export async function stopIncluding(form: FormData) {
  const slug = Slug.parse(form.get('church')); const record = Id.parse(form.get('record')); const id = Id.parse(form.get('rule'));
  await run(where(slug, record), (q) => q(`update pathway_includes set removed_at = now() where id = $1`, [id]));
  redirect(`${where(slug, record)}&ok=${encodeURIComponent('Stopped. New pathways won’t get it automatically. Pathways that already teach it keep it until you edit them.')}#include`);
}
