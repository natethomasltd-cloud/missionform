import Link from 'next/link';
import type { Journey } from '@/lib/journey';
import type { Note } from '@/lib/mentoring';
import { whereIAm } from '@/lib/journey';
import { backgroundCheckSubmitted, respond } from '@/app/journey/actions';
import { BackgroundGate } from './background-gate';
import { sundayWords } from '@/lib/sundays';

// The volunteer's phone journey (MF-016), from the prototype (reference/riverbend: sInvite, sHome) in the
// MF-DES-001 frame (reference/design/volunteer-onboarding-mobile.png). Warm words, clear progress, one next action.

const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const stepHref = (slug: string, j: string, key: string) => `/journey/${j}?church=${slug}&step=${key}`;

export function Invitation({ churchSlug, churchName, me, j, notes = [] }: { churchSlug: string; churchName: string; me: string; j: Journey; notes?: Note[] }) {
  const personal = notes.find((n) => n.kind === 'invitation');
  const team = j.ministry ?? j.pathway;
  return (
    <section className="journey card clip" aria-labelledby={`inv-${j.id}`}>
      <div className="jhead">
        <p className="where">{churchName}</p>
        <h2 id={`inv-${j.id}`}>{me}, we would love to have you on the {team} team.</h2>
      </div>
      <div style={{ padding: 'var(--mf-space-5)', display: 'grid', gap: 'var(--mf-space-4)' }}>
        {personal && <blockquote style={{ margin: 0, padding: 'var(--mf-space-3) var(--mf-space-4)', borderLeft: '3px solid var(--mf-accent)', background: 'var(--mf-raised)' }}><p>“{personal.body}”</p><p className="small muted mt-2">{personal.by}</p></blockquote>}
        {j.leader && <p>{j.leader} invited you to serve as {j.role ? `a ${j.role.toLowerCase()}` : 'part of the team'}{j.mentor ? `, with ${j.mentor} walking alongside you as your mentor` : ''}.</p>}
        <p className="muted">Six stages, at your pace, mostly on your phone. A mentor walks the last part with you. You can step back any time.</p>
        <form action={respond} className="stack-sm">
          {hidden('church', churchSlug)}{hidden('enrollment', j.id)}
          <button className="btn pri go" name="response" value="accepted" type="submit">Yes, I’m in</button>
          <button className="btn" name="response" value="declined" type="submit">Not right now</button>
        </form>
      </div>
    </section>
  );
}

export function Declined({ churchSlug, j }: { churchSlug: string; j: Journey }) {
  return (
    <section className="journey card pad stack">
      <h3>{j.answer === 'declined' ? `You said not right now to ${j.ministry ?? j.pathway}.` : `You’ve stepped back from ${j.ministry ?? j.pathway}.`}</h3>
      <p className="muted">That’s okay. {j.answer === 'stepped_back' ? 'Everything you’d done is kept. ' : ''}If you change your mind, you can pick it back up here.</p>
      <form action={respond}>{hidden('church', churchSlug)}{hidden('enrollment', j.id)}
        <button className="btn" name="response" value="accepted" type="submit">I’d like to start after all</button></form>
    </section>
  );
}

// preview: the pathway studio shows this same screen for a version nobody is on yet; nothing in it can be pressed.
export function JourneyHome({ churchSlug, churchName, me, j, preview = false, notes = [] }: { churchSlug: string; churchName: string; me: string; j: Journey; preview?: boolean; notes?: Note[] }) {
  const words = notes.filter((n) => n.kind !== 'invitation').slice(0, 3);
  const w = whereIAm(j.steps);
  const headline = w.done === w.total ? `${me}, you’ve done every step. Thank you for serving.`
    : w.untilFirst ? `${me}, you’re ${plural(w.untilFirst, 'step', 'steps')} from your first Sunday.`
    : `${me}, you’re on your way.`;
  return (
    <section className="journey" aria-labelledby={`j-${j.id}`}>
      <div className="jhead">
        <p className="where">{churchName}{j.ministry ? ` · ${j.ministry}` : ''}</p>
        <h2 id={`j-${j.id}`}>{headline}</h2>
        <div className="jbar" role="img" aria-label={`${w.done} of ${w.total} steps done`}><i style={{ width: `${w.percent}%` }} /></div>
        <p className="meta">{j.role ?? j.pathway} path · {w.done} of {w.total} steps done</p>
      </div>
      {!preview && j.gate?.state === 'needed' && <BackgroundGate label={j.gate.label} url={j.gate.url} note={j.gate.note} church={churchSlug} enrollment={j.id} action={backgroundCheckSubmitted} />}
      {!preview && j.gate?.state === 'submitted' && <p className="small muted">Background check: thanks for filling it out. Keep going; your shadow Sunday opens when it clears.</p>}
      {!preview && j.gate?.state === 'in_progress' && <p className="small muted">Background check: in progress. Keep going; your shadow Sunday opens when it clears.</p>}
      {!preview && j.gate?.state === 'in_review' && <p className="small muted">Background check: our safeguarding lead is looking at it and will be in touch. Keep going with everything else.</p>}
      <ol className="jlist">
        {foundationsDone(w.stages) && (
          <li><span className="jdot done" aria-hidden="true">✓</span><div><b>Foundations</b><p>Done{foundationsDate(w.stages) ? ` ${foundationsDate(w.stages)}` : ''}. These count for every role.</p></div></li>
        )}
        {w.stages.map((st, i) => {
          if (foundationsDone(w.stages) && st.key.startsWith('foundation:')) return null;   // shown as the one line above
          const done = st.steps.every((s) => s.state === 'done');
          const now = i === w.current;
          const left = st.steps.filter((s) => s.state !== 'done').length;
          const nextHere = st.steps.find((s) => s.state === 'available');
          return (
            <li key={st.key} className={!done && !now ? 'later' : ''}>
              <span className={`jdot${done ? ' done' : now ? ' now' : ''}`} aria-hidden="true">{done ? '✓' : ''}</span>
              <div>
                <b>{st.name}</b>
                <p>{done ? 'Done' : now ? `${plural(left, 'thing', 'things')} left in this stage. No rush.${nextHere ? ` Next: ${nextHere.title}` : ''}` : `${plural(st.steps.length, 'step', 'steps')}`}</p>
                <span className="sr-only">{done ? 'Stage done' : now ? 'Current stage' : 'Later stage'}</span>
                {now && (
                  <div className="jsteps">
                    {st.steps.map((s) => s.state === 'locked' || preview
                      ? <div key={s.activity_key} className="jstep" aria-disabled="true"><span className={s.state === 'locked' ? 'muted' : ''}>{s.title}</span><span className={`tag ${s.state === 'locked' ? 't-n' : 't-teal'}`}>{s.state === 'locked' ? 'Later' : 'Open'}</span></div>
                      : <Link key={s.activity_key} className="jstep" href={stepHref(churchSlug, j.id, s.activity_key)}>
                          <span>{s.title}</span>
                          {s.state === 'done' && s.updated ? <span className="tag t-warn">Updated</span>
                            : s.state === 'done' ? <span className="tag t-good">Done</span>
                            : s.kind === 'shadow' && j.shadow?.status === 'confirmed' ? <span className="tag t-good">{sundayWords(j.shadow.sunday).replace(/^\w+, /, '')}</span>
                            : s.kind === 'shadow' && j.gate && j.gate.state !== 'cleared' ? <span className="tag t-n">After your check clears</span>
                            : s.kind === 'shadow' ? <span className="tag t-teal">Pick a Sunday</span>
                            : s.recorder === 'mentor' ? <span className="tag t-teal">With {j.mentor ?? 'your mentor'}</span>
                            : s.recorder === 'leader' ? <span className="tag t-teal">With {j.leader ?? 'your leader'}</span>
                            : <span className="tag t-teal">Open</span>}
                        </Link>)}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {w.next && (
        <div className="jnext">
          <p className="eyebrow">{w.next.kind === 'lesson' ? 'Next lesson' : 'Next step'}</p>
          <h3>{w.next.title}</h3>
          <p className="small muted">{w.next.recorder === 'self' ? (w.next.kind === 'lesson' ? 'At your pace. Most lessons take about ten minutes.' : 'At your pace.') : `You’ll do this with ${w.next.recorder === 'mentor' ? j.mentor ?? 'your mentor' : j.leader ?? 'your leader'}.`}</p>
          {preview ? <span className="btn pri go" aria-disabled="true">Continue →</span> : <Link className="btn pri go" href={stepHref(churchSlug, j.id, w.next.activity_key)}>Continue →</Link>}
        </div>
      )}
      {!preview && j.steps.some((s) => s.updated) && (
        <div className="jnext" style={{ marginTop: 0, borderColor: 'var(--mf-caution)' }}>
          <p className="eyebrow text-caution">Updated since you did it</p>
          {j.steps.filter((s) => s.updated).map((s) => <Link key={s.activity_key} className="jstep" href={stepHref(churchSlug, j.id, s.activity_key)}><span>{s.title}</span><span className="tag t-warn">Read again</span></Link>)}
        </div>
      )}
      {words.length > 0 && (
        <div className="jnext" style={{ marginTop: 0 }}>
          <p className="eyebrow">From the people walking with you</p>
          {words.map((n) => <p key={n.id} className="small"><span className="tiny muted">{n.by} · {n.on}</span><br />{n.body}</p>)}
        </div>
      )}
      {j.ready && <p className="notice" style={{ margin: '0 var(--mf-space-5) var(--mf-space-4)', background: 'var(--mf-success-bg)', color: 'var(--mf-success)' }}>{j.leader ?? 'Your leader'} confirmed you’re ready for your first Sunday.</p>}
      {!preview && <form action={respond} style={{ padding: '0 var(--mf-space-5) var(--mf-space-5)' }}>
        {hidden('church', churchSlug)}{hidden('enrollment', j.id)}
        <button className="btn sm" name="response" value="stepped_back" type="submit" style={{ border: 0, background: 'none', color: 'var(--mf-muted)', textDecoration: 'underline' }}>Need to step back for a while?</button>
      </form>}
    </section>
  );
}

// Volunteer with more than one pathway: pick one to work on. Invitations waiting for an answer come first,
// then pathways in progress, then finished ones and ones they stepped back from.
export function JourneyPicker({ churchSlug, journeys, selected }: { churchSlug: string; journeys: Journey[]; selected: string }) {
  if (journeys.length < 2) return null;
  return (
    <nav className="jpick" aria-label="Your pathways">
      <p className="eyebrow">Your pathways</p>
      <div className="jpick-list">
        {journeys.map((j) => {
          const w = whereIAm(j.steps);
          const status = j.answer === null ? 'Invitation' : j.answer !== 'accepted' ? 'Stepped back' : w.done === w.total ? 'Finished' : `${w.done} of ${w.total}`;
          return (
            <a key={j.id} href={`/?church=${churchSlug}&view=volunteer&journey=${j.id}`} className={`jpick-item${j.id === selected ? ' on' : ''}`} aria-current={j.id === selected ? 'page' : undefined}>
              <b>{j.role ?? j.pathway}</b>
              <span className="tiny muted">{j.ministry ?? 'Church-wide'} · {status}</span>
              {j.answer === 'accepted' && w.done < w.total && <span className="jpick-bar" aria-hidden="true"><i style={{ width: `${w.percent}%` }} /></span>}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

// Church-wide foundations finished once count on every pathway: shown as one line, not stage by stage (MF-D-43).
type Stage = ReturnType<typeof whereIAm>['stages'][number];
function foundationsDone(stages: Stage[]) {
  const f = stages.filter((st) => st.key.startsWith('foundation:'));
  return f.length > 0 && f.every((st) => st.steps.every((s) => s.state === 'done'));
}
function foundationsDate(stages: Stage[]) {
  const last = stages.filter((st) => st.key.startsWith('foundation:')).flatMap((st) => st.steps).map((s) => s.done_at).filter(Boolean).sort().at(-1);
  return last ? new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null;
}
