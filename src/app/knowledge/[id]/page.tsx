export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { record, CATEGORY_WORDS, isLesson, type Body, type Revision } from '@/lib/knowledge';
import { LessonFields, LessonView } from '@/components/lesson';
import { ChurchShell, perspectivesFor } from '@/components/shell';
import { decide, includeEverywhere, newRevision, saveDraft, setArchived, stopIncluding } from '../actions';
import { publishUpdate } from '@/app/leading/actions';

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
  const { rec, revisions, liveRevisionId, impact, ministries, includes, canBuild, stages, allMinistries } = data;
  // Where this document can be included automatically (MF-D-30): the church-wide foundations, which every pathway
  // builds on, or every pathway of one ministry. A ministry's own document only goes into that ministry's pathways.
  const DEFAULT_STAGES: Record<string, [string, string][]> = { church: [['belong', 'Belong'], ['understand', 'Understand']], ministry: [['equip', 'Equip'], ['grow', 'Grow']] };
  const stagesFor = (m: string | null) => {
    const found = stages.filter((x) => x.ministry_id === m).map((x) => [x.key, x.name] as [string, string]);
    return found.length ? found : DEFAULT_STAGES[m ? 'ministry' : 'church'];
  };
  const scopes: [string | null, string][] = rec.ministry_id
    ? [[rec.ministry_id, `Every ${rec.ministry} pathway`]]
    : [[null, 'Every pathway (church-wide foundations)'], ...allMinistries.map((m) => [m.id, `Every ${m.name} pathway`] as [string, string])];
  const taken = new Set(includes.map((i) => i.ministry_id ?? 'church'));
  const choices = scopes.filter(([m]) => !taken.has(m ?? 'church'))
    .flatMap(([m, label]) => stagesFor(m).map(([k, n]) => ({ value: `${m ?? 'church'}|${k}`, label: `${label} · ${n}` })));
  const preferred = rec.ministry_id ? `${rec.ministry_id}|equip` : rec.category === 'belief' ? 'church|belong' : 'church|understand';
  const stageName = (m: string | null, k: string) => stagesFor(m).find(([x]) => x === k)?.[1] ?? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const published = impact.filter((i) => i.status === 'published');
  const peopleNow = published.reduce((n, i) => n + i.people_on_it, 0);
  const affected = [...new Map(published.filter((i) => i.ministry_id).map((i) => [i.ministry_id!, i.ministry!])).entries()];
  const notifyTo = published.some((i) => i.is_foundation) ? ministries.map((m) => [m.id, m.name] as const) : affected;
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

        {(rec.can_edit || rec.can_approve) && (
          <section className="card pad" aria-labelledby="used" style={{ display: 'grid', gap: 'var(--mf-space-3)', borderColor: open && published.length ? 'var(--mf-caution)' : undefined }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3 id="used">Where this is taught</h3>
              {published.length > 0 && <span className="tag t-warn">{peopleNow} {peopleNow === 1 ? 'person is' : 'people are'} on these pathways now</span>}
            </div>
            {impact.length ? (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {impact.map((i) => (
                  <li key={`${i.version_id}-${i.step_key}`} className="row" style={{ justifyContent: 'space-between', padding: 'var(--mf-space-2) 0', borderTop: '1px solid var(--mf-line)' }}>
                    <span><Link href={`/pathways/${i.pathway_id}?church=${church.slug}`}><b>{i.pathway}</b></Link> <span className="small muted">· version {i.version}{i.ministry ? ` · ${i.ministry}` : i.is_foundation ? ' · church-wide' : ''} · lesson “{i.step_title}”</span></span>
                    <span className="row" style={{ gap: 6 }}><span className={`tag ${i.status === 'published' ? 't-good' : 't-n'}`}>{i.status === 'published' ? 'Published' : 'Draft'}</span>{i.people_on_it > 0 && <span className="tag t-n">{i.people_on_it} on it</span>}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="small muted">No pathway teaches this yet.</p>}
            {open && published.length > 0 && <p className="small">Approving the open revision changes what {peopleNow === 1 ? 'this person sees' : `these ${peopleNow} people see`} the next time they open the lesson. Anyone who already finished it will see it marked “Updated”.</p>}
            {!open && liveRevisionId && notifyTo.length > 0 && rec.can_edit && (
              <form action={publishUpdate} style={{ display: 'grid', gap: 'var(--mf-space-2)', borderTop: '1px solid var(--mf-line)', paddingTop: 'var(--mf-space-3)' }}>
                <input type="hidden" name="church" value={church.slug} /><input type="hidden" name="view" value="leader" /><input type="hidden" name="record" value={rec.id} />
                <label htmlFor="upt" style={{ margin: 0 }}>Let the people serving know it changed</label>
                <div className="row">
                  <select name="for" aria-label="Ministry" style={{ width: 'auto' }}>{notifyTo.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
                  <input id="upt" type="text" name="title" defaultValue={`Updated: ${rec.title}`} style={{ flex: '1 1 240px', width: 'auto' }} />
                  <button className="btn sm" type="submit">Publish update</button>
                </div>
              </form>
            )}
          </section>
        )}
        {(canBuild || includes.length > 0) && rec.can_edit && !rec.archived && (
          <section id="include" className="card pad" aria-labelledby="inch" style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
            <h3 id="inch">Include automatically</h3>
            <p className="small muted">Put this in every pathway, or every pathway in a ministry, at the stage you choose. Pathways built later get it too. People already on a pathway stay on their version until you move everyone.</p>
            {includes.map((i) => (
              <div key={i.id} className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--mf-line)', paddingTop: 'var(--mf-space-2)' }}>
                <span><b>{i.ministry ? `Every ${i.ministry} pathway` : 'Every pathway'}</b> <span className="small muted">· {stageName(i.ministry_id, i.stage_key)} · added by {i.added_by} on {day(i.added_at)}</span></span>
                {canBuild && <form action={stopIncluding}>{hidden('church', church.slug)}{hidden('record', rec.id)}{hidden('rule', i.id)}<button className="btn sm" type="submit">Stop including</button></form>}
              </div>
            ))}
            {canBuild && choices.length > 0 && (
              <form action={includeEverywhere} className="row" style={{ borderTop: includes.length ? '1px solid var(--mf-line)' : undefined, paddingTop: includes.length ? 'var(--mf-space-3)' : undefined }}>
                {hidden('church', church.slug)}{hidden('record', rec.id)}
                <select name="where" aria-label="Where to include it" defaultValue={choices.some((c) => c.value === preferred) ? preferred : choices[0].value} style={{ flex: '1 1 260px', width: 'auto' }}>
                  {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <button className="btn pri sm" type="submit">Include</button>
              </form>
            )}
            {!live && <p className="tiny muted">Volunteers see the lesson once this document is approved.</p>}
          </section>
        )}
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
