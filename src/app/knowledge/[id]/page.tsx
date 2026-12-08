export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { record, CATEGORY_WORDS, isLesson, type Body, type Revision } from '@/lib/knowledge';
import { LessonFields, LessonView } from '@/components/lesson';
import { ChurchShell, perspectivesFor } from '@/components/shell';
import { decide, newRevision, saveDraft, setArchived } from '../actions';

const STATUS: Record<string, [string, string]> = {
  draft: ['Draft', 't-teal'], in_review: ['Waiting for review', 't-warn'], approved: ['Approved', 't-good'],
  superseded: ['Replaced by a newer revision', 't-n'], rejected: ['Sent back', 't-bad'],
};
const day = (ts: string | null) => (ts ? ts.slice(0, 10) : '');

function Content({ body }: { body: Body }) {
  return isLesson(body) ? <LessonView l={body} /> : <Words text={body.text ?? body.summary} />;
}

function Words({ text }: { text?: string }) {
  if (!text?.trim()) return <p className="muted">Nothing written yet.</p>;
  return <div style={{ display: 'grid', gap: 12 }}>{text.trim().split(/\n{2,}/).map((p, i) => <p key={i} style={{ whiteSpace: 'pre-line' }}>{p}</p>)}</div>;
}

function Trail({ r }: { r: Revision }) {
  const parts = [
    r.submitted_by_name && `Sent for review by ${r.submitted_by_name} on ${day(r.submitted_at)}`,
    r.approved_by_name && `Approved by ${r.approved_by_name} on ${day(r.approved_at)}`,
    r.rejected_by_name && `Sent back by ${r.rejected_by_name} on ${day(r.rejected_at)}`,
    r.effective_on && r.status !== 'rejected' && `In effect from ${r.effective_on}`,
  ].filter(Boolean);
  return parts.length ? <p className="tiny muted">{parts.join(' · ')}</p> : null;
}

export default async function KnowledgePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ church?: string; err?: string; ok?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const churches = await myChurches(session);
  const church = churches.find((c) => c.slug === sp.church) ?? churches[0];
  if (!church) redirect('/');
  const data = await record(session, church.id, id);
  if (!data) notFound(); // not found and not allowed look the same, on purpose
  const { rec, revisions, liveRevisionId } = data;
  const origin = (r?: Revision) => r?.origin === 'starter' ? ' · starter' : '';
  const { me } = await churchHome(session, church.id);
  const perspectives = perspectivesFor(me?.roles ?? []);
  const active = perspectives.some((p) => p.key === 'admin') ? 'admin' : perspectives.some((p) => p.key === 'leader') ? 'leader' : 'journey';

  const live = revisions.find((r) => r.id === liveRevisionId);
  const open = revisions.find((r) => r.status === 'draft' || r.status === 'in_review');
  const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;
  const ids = (r?: Revision) => <>{hidden('church', church.slug)}{hidden('record', rec.id)}{r && hidden('revision', r.id)}</>;

  return (
    <ChurchShell church={church} churches={churches} perspectives={perspectives} active={active}
      devNote={devAuthEnabled() ? 'Development build · fictional churches only' : undefined}>
      <div style={{ display: 'grid', gap: 20, maxWidth: 860 }}>
        <Link className="small" href={`/?church=${church.slug}&view=${active}`}>← Back</Link>
        <header>
          <p className="eyebrow">{CATEGORY_WORDS[rec.category]} · {rec.ministry ?? 'Church-wide'}</p>
          <h2 className="h">{rec.title}</h2>
          <div className="row" style={{ marginTop: 10 }}>
            {rec.archived && <span className="tag t-n">Archived</span>}
            {rec.starter && !live && <span className="tag t-warn">Starter content · not yet approved by your church</span>}
            {rec.starter && live && <span className="tag t-n">Adapted from MissionForm starter content</span>}
            {rec.owner && <span className="small muted">Owner: {rec.owner}</span>}
            {rec.next_review_on && <span className="small muted">· Next review {rec.next_review_on}</span>}
          </div>
        </header>
        {sp.err && <p className="notice danger" role="alert">{sp.err}</p>}
        {sp.ok && <p className="notice" role="status" style={{ background: 'var(--good-bg)', color: 'var(--good)' }}>{sp.ok}</p>}

        <section className="card pad" aria-labelledby="live">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3 id="live">What volunteers see</h3>
            {live && <span className="tag t-good">Revision {live.revision}</span>}
          </div>
          <div style={{ marginTop: 12 }}>
            {live ? <><Content body={live.body} /><div style={{ marginTop: 12 }}><Trail r={live} /></div></>
              : <p className="empty">Nothing approved yet, so volunteers don’t see this document.</p>}
          </div>
        </section>

        {(rec.can_edit || rec.can_approve) && open && (
          <section className="card pad" aria-labelledby="open" style={{ borderColor: open.status === 'in_review' ? 'var(--warn)' : undefined }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3 id="open">Revision {open.revision}{origin(open)}</h3>
              <span className={`tag ${STATUS[open.status][1]}`}>{STATUS[open.status][0]}</span>
            </div>
            {open.status === 'draft' && !rec.can_edit ? (
              <p className="small muted" style={{ marginTop: 12 }}>A new draft is being written. You’ll be able to review it once it’s sent for review.</p>
            ) : open.status === 'draft' ? (
              <form action={saveDraft} style={{ display: 'grid', gap: 14, marginTop: 12 }}>
                {ids(open)}
                {isLesson(open.body) ? <LessonFields l={open.body} /> : (
                  <div><label htmlFor="text">The words</label>
                    <textarea id="text" name="text" defaultValue={open.body.text ?? ''} style={{ minHeight: 260 }} placeholder="Write it the way you’d explain it to a new volunteer on their first Sunday." /></div>
                )}
                <div style={{ maxWidth: 260 }}><label htmlFor="eff">In effect from</label>
                  <input id="eff" type="date" name="effective_on" defaultValue={open.effective_on ?? ''} style={{ width: '100%', minHeight: 44, border: '1px solid var(--line2)', borderRadius: 8, padding: '8px 12px', background: 'var(--card)' }} />
                  <p className="tiny muted" style={{ marginTop: 4 }}>Leave empty to start the day it’s approved.</p></div>
                <div className="row">
                  <button className="btn" name="intent" value="save" type="submit">Save draft</button>
                  <button className="btn pri" name="intent" value="submit" type="submit">Send for review</button>
                </div>
              </form>
            ) : (
              <>
                <div style={{ marginTop: 12 }}><Content body={open.body} /></div>
                <div style={{ marginTop: 12 }}><Trail r={open} /></div>
                {rec.can_approve ? (
                  <form action={decide} style={{ display: 'grid', gap: 12, marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
                    {ids(open)}
                    <div><label htmlFor="note">Note to the author (needed if you send it back)</label><textarea id="note" name="note" style={{ minHeight: 72 }} /></div>
                    <div className="row">
                      <button className="btn pri" name="decision" value="approved" type="submit">Approve</button>
                      <button className="btn" name="decision" value="rejected" type="submit">Send back</button>
                      {rec.can_edit && <button className="btn" name="decision" value="draft" type="submit">Withdraw to draft</button>}
                    </div>
                    <p className="tiny muted">You’re a named approver for {CATEGORY_WORDS[rec.category].toLowerCase()} documents. Approving puts your name on it; approved words can’t be edited afterwards.</p>
                  </form>
                ) : (
                  <div style={{ display: 'grid', gap: 12, marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
                    <p className="small">
                      {rec.approvers.length
                        ? <>Waiting for {rec.approvers.length === 1 ? 'the' : 'a'} named approver for {CATEGORY_WORDS[rec.category].toLowerCase()} documents: <b>{rec.approvers.join(', ')}</b>.</>
                        : <>Nobody is named yet to approve {CATEGORY_WORDS[rec.category].toLowerCase()} documents{rec.ministry ? ` in ${rec.ministry}` : ''}. Your church admin names approvers in the Administrator view.</>}
                    </p>
                    {rec.can_edit && <form action={decide}>{ids(open)}<button className="btn" name="decision" value="draft" type="submit">Withdraw to draft</button></form>}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {rec.can_edit && !open && !rec.archived && (
          <form action={newRevision}>{ids()}<button className="btn" type="submit">Start a new revision</button></form>
        )}

        <section className="card" aria-labelledby="history">
          <div className="pad"><h3 id="history">Revision history</h3></div>
          <div className="list" style={{ padding: '0 22px 12px' }}>
            {revisions.filter((r) => r.id !== open?.id).map((r) => (
              <div key={r.id}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b>Revision {r.revision}</b><span className={`tag ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
                </div>
                <Trail r={r} />
                {r.decision_note && <p className="small" style={{ marginTop: 6 }}>“{r.decision_note}”</p>}
              </div>
            ))}
            {revisions.length === (open ? 1 : 0) && <p className="muted small">No earlier revisions.</p>}
          </div>
        </section>

        {rec.can_edit && (
          <form action={setArchived}>{ids()}{hidden('archive', rec.archived ? 'no' : 'yes')}
            <button className="btn sm" type="submit">{rec.archived ? 'Restore this document' : 'Archive this document'}</button>
          </form>
        )}
      </div>
    </ChurchShell>
  );
}
