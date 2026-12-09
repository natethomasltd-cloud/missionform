export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { journeyStep } from '@/lib/journey';
import { isLesson } from '@/lib/knowledge';
import { ChurchShell, perspectivesFor } from '@/components/shell';
import { Practice } from '@/components/practice';
import { completeAndReturn, completeStep, requestShadow, saveReflection } from '../actions';
import { nextSundays, sundayWords } from '@/lib/sundays';

// One step of the volunteer's journey: a lesson in the prototype's seven parts (sLesson), or a step page (sItem).
// A lesson shows only the church's approved words; starter content waits for the church's approver.
export default async function StepPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ church?: string; step?: string; err?: string; ok?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const { id } = await params;
  const sp = await searchParams;
  if (!z.string().uuid().safeParse(id).success || !sp.step || !/^[a-z0-9_]{1,60}$/.test(sp.step)) notFound();
  const churches = await myChurches(session);
  const church = churches.find((c) => c.slug === sp.church) ?? churches[0];
  if (!church) redirect('/');
  const data = await journeyStep(session, church.id, id, sp.step);
  if (!data) notFound();
  const { journey: j, step, lesson, documentTitle, reflection } = data;
  const { me } = await churchHome(session, church.id);
  const back = `/?church=${church.slug}&view=volunteer&journey=${j.id}`;
  // What comes after this step, in order: if it's theirs to do, offer to go straight there.
  const here = j.steps.findIndex((s) => s.activity_key === step.activity_key && s.source_enrollment === step.source_enrollment);
  const after = j.steps.slice(here + 1).find((s) => s.state !== 'done') ?? null;
  const continueTo = after && after.recorder === 'self' ? after : null;
  const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;
  const ids = <>{hidden('church', church.slug)}{hidden('enrollment', j.id)}{hidden('source', step.source_enrollment)}{hidden('step', step.activity_key)}</>;
  const mine = step.recorder === 'self';
  const withWho = step.recorder === 'mentor' ? (j.mentor ? `${j.mentor}, your mentor` : 'your mentor') : (j.leader ? `${j.leader}, your leader` : 'your ministry leader');
  const l = lesson && isLesson(lesson.body) ? lesson.body : null;
  const canReflect = !!l?.reflect || step.kind === 'reflect' || step.kind === 'lesson';
  const words = lesson && !l ? (lesson.body as { text?: string; summary?: string }).text ?? (lesson.body as { summary?: string }).summary : null;

  // What each kind of step says, in the prototype's words.
  const ABOUT: Record<string, string> = {
    welcome: 'Whatever brought you here, we are glad you are part of this. Serving is not about filling a slot.',
    mentor: `${j.mentor ?? 'Your mentor'} will reach out this week to get to know you before you serve together.`,
    shadow: `You’ll watch first, then do it with ${j.mentor ?? 'your mentor'} beside you. Your team schedules the Sunday where it already schedules.`,
    reflect: 'After you’ve served alongside your mentor, write what stood out. Your mentor reads it; nobody grades it.',
    convo: `${j.leader ?? 'Your leader'} will sit down with you for about twenty minutes. It is a conversation, not an exam: how you are doing, what you have learned, any questions.`,
    first: `Your first Sunday serving. ${j.mentor ?? 'Your mentor'} will be nearby. Afterwards, ${j.leader ?? 'your leader'} will check in.`,
    refresh: 'Every few months, a short refresher and any procedure updates. And a note from your leader, because what you do matters.',
    lead: `Some people find they love helping others get started. If that’s you, mark this and ${j.leader ?? 'your leader'} will know.`,
  };

  return (
    <ChurchShell church={church} churches={churches} perspectives={perspectivesFor(me?.roles ?? [])} active="volunteer"
      devNote={devAuthEnabled() ? 'Development build · fictional churches only' : undefined}>
      <article className="jpage">
        <Link href={back} className="back" style={{ display: 'inline-flex', alignItems: 'center' }}>← {j.role ?? j.pathway} pathway</Link>
        <header style={{ display: 'grid', gap: 'var(--mf-space-2)' }}>
          <p className="eyebrow" style={{ color: 'var(--mf-accent-text)' }}>{step.stage_name}{documentTitle && l ? ` · ${documentTitle}` : ''}</p>
          <h2 className="h">{step.title}</h2>
          {step.state === 'done' && <span className="tag t-good" style={{ justifySelf: 'start' }}>Done</span>}
          {step.updated && <p className="notice warn">Updated since you did it. The words below are the current ones your church approved.</p>}
        </header>
        {sp.err && <p className="notice danger" role="alert">{sp.err}</p>}
        {sp.ok && <p className="notice" role="status" style={{ background: 'var(--mf-success-bg)', color: 'var(--mf-success)' }}>{sp.ok}</p>}

        {step.record_id && !lesson ? (
          <p className="empty">This lesson isn’t ready yet. {church.branding.displayName ?? church.name} is still approving the words, and it will appear here as soon as they do.</p>
        ) : l ? (
          <div className="card" style={{ overflow: 'hidden' }}>
            {l.why && <div className="lsec"><h4>Why this matters</h4><p>{l.why}</p></div>}
            {l.heart && <div className="lsec"><h4>The heart behind it</h4><p>{l.heart}</p></div>}
            {!!l.how?.length && <div className="lsec"><h4>How we do it here</h4><ol style={{ margin: 0, paddingLeft: 20 }}>{l.how.map((h, i) => <li key={i} style={{ marginBottom: 6 }}>{h}</li>)}</ol></div>}
            {l.practice && <div className="lsec"><h4>What this looks like</h4><p>{l.practice}</p></div>}
            {l.scenario && <Practice question={l.scenario.question} options={l.scenario.options} />}
            {documentTitle && <div className="lsec"><p style={{ font: 'var(--mf-type-source)', color: 'var(--mf-muted)' }}>Source: {documentTitle}, approved by your church</p></div>}
          </div>
        ) : (
          <div className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
            {words && <p>{words}</p>}
            {(ABOUT[step.kind] || !words) && <p>{ABOUT[step.kind] ?? 'A step your church added to this pathway.'}</p>}
          </div>
        )}

        {mine && step.state !== 'locked' && (!step.record_id || lesson) && (step.state !== 'done' || canReflect) && (
          <form className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
            {ids}
            {canReflect && (
              <div>
                <label htmlFor="reflection">{l?.reflect ?? 'What stood out to you?'}</label>
                <textarea id="reflection" name="reflection" defaultValue={reflection} placeholder="A sentence or two is plenty. Your mentor can read this." />
              </div>
            )}
            {step.state === 'done'
              ? canReflect && <button className="btn" formAction={saveReflection} type="submit">Save my reflection</button>
              : <div className="dock" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--mf-space-2)' }}>
                  {step.kind === 'lead'
                    ? <button className="btn pri go" formAction={completeAndReturn} type="submit">Tell my leader I’m interested</button>
                    : continueTo
                      ? <><button className="btn pri go" formAction={completeStep} type="submit">Mark as done &amp; continue to “{continueTo.title}”</button>
                          <button className="btn" formAction={completeAndReturn} type="submit">Mark as done &amp; return to pathway</button></>
                      : <button className="btn pri go" formAction={completeAndReturn} type="submit">Mark as done &amp; return to pathway</button>}
                </div>}
          </form>
        )}
        {step.kind === 'shadow' && step.state !== 'done' && (
          <section className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-3)' }} aria-labelledby="pick">
            {j.shadow?.status === 'confirmed' ? (
              <><h3 id="pick">Shadow: {sundayWords(j.shadow.sunday)}{j.mentor ? ` with ${j.mentor}` : ''}</h3><p className="muted">Arrive 45 minutes early. You’ll watch first, then do it with {j.mentor ?? 'your mentor'} beside you.</p></>
            ) : (
              <>
                <h3 id="pick">Pick a Sunday that works for you</h3>
                {j.shadow?.status === 'requested' && <p className="notice" style={{ background: 'var(--mf-info-bg)', color: 'var(--mf-info)' }}>You asked for {sundayWords(j.shadow.sunday)}. Waiting for {j.mentor ?? 'your mentor'} to confirm.</p>}
                {j.shadow?.status === 'declined' && <p className="notice warn">{j.mentor ?? 'Your mentor'} can’t do {sundayWords(j.shadow.sunday)}. Pick another Sunday.</p>}
                <form action={requestShadow} style={{ display: 'grid', gap: 'var(--mf-space-2)' }}>
                  {hidden('church', church.slug)}{hidden('enrollment', j.id)}{hidden('step', step.activity_key)}
                  {nextSundays().map((d) => <button key={d} className="opt" name="sunday" value={d} type="submit" aria-pressed={j.shadow?.sunday === d && j.shadow.status === 'requested'}>{sundayWords(d)}</button>)}
                </form>
                <p className="tiny muted">{j.mentor ?? 'Your mentor'} gets your request and confirms it. Your team still schedules the day where it always does.</p>
              </>
            )}
          </section>
        )}
        {!mine && step.state !== 'done' && (
          <p className="notice" style={{ background: 'var(--mf-info-bg)', color: 'var(--mf-info)' }}>You’ll do this with {withWho}. They’ll mark it done.</p>
        )}
        {step.state === 'locked' && step.kind !== 'shadow' && <p className="empty">This opens once you’ve finished what comes before it. No rush.</p>}
      </article>
    </ChurchShell>
  );
}
