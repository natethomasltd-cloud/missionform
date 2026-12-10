import type { Person } from '@/lib/mentoring';
import { sundayWords } from '@/lib/sundays';
import { InviteForm } from './invite';
import { Section } from './ui';
import { LocalTime } from './pco-review';
import type { Scheduled } from '@/lib/mentoring';
import { acknowledgeUpdate, answerShadow, changeMentor, invite, markSafeguarding, publishUpdate, recordConversation, setNoteReaders, writeEncouragement, writeFeedback } from '@/app/leading/actions';

// Mentor and ministry leader views (MF-017), from the prototype (reference/riverbend: vMentor, vLeader) in the
// MF-DES-001 frame. Leaders see what needs a decision first. Feedback is words, never a score.

const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;
const ITEM: Record<string, string> = { background_check: 'Background check', policy_signed: 'Child safety policy signed', training: 'Safeguarding training' };
const initials = (n: string) => n.split(' ').map((x) => x[0]).join('').slice(0, 2);
const Avatar = ({ name }: { name: string }) => <span className="av" aria-hidden="true">{initials(name)}</span>;

function status(p: Person) {
  if (p.ready === 'ready') return ['Ready to serve', 't-good'];
  if (p.stageIndex >= 3) return ['Shadowing soon', 't-teal'];
  return ['Learning', 't-n'];
}

export function MentorView({ churchSlug, mentees }: { churchSlug: string; mentees: Person[] }) {
  if (!mentees.length) return <p className="empty">Nobody is assigned to you yet. When a leader asks you to walk with someone, they’ll appear here.</p>;
  return (
    <div className="stack-lg">
      <p className="muted">Where each person is, what they wrote in their reflections, and your notes. Feedback is words, never a score.</p>
      {mentees.filter((p) => p.shadow?.status === 'requested').map((p) => (
        <form key={`sh-${p.enrollment}`} action={answerShadow} className="card pad row" style={{ justifyContent: 'space-between', borderColor: 'var(--mf-accent)' }}>
          {hidden('church', churchSlug)}{hidden('view', 'mentor')}{hidden('enrollment', p.enrollment)}
          <span><b>{p.first} would like to shadow on {sundayWords(p.shadow!.sunday)}.</b></span>
          <span className="row gap-2">
            <button className="btn pri sm" name="answer" value="confirmed" type="submit">That works</button>
            <button className="btn sm" name="answer" value="declined" type="submit">Pick another</button>
          </span>
        </form>
      ))}
      {mentees.map((p) => {
        const [word, tag] = status(p);
        return (
          <section key={p.enrollment} className="card pad stack" aria-label={p.name}>
            <div className="person card-head">
              <Avatar name={p.name} />
              <div><b>{p.name}</b><div className="small muted">{p.role}{p.ministry ? `, ${p.ministry}` : ''} · {p.stage}{p.next ? ` · next: ${p.next}` : ''}</div></div>
              <span className={`tag ${tag}`}>{word}</span>
            </div>
            {p.shadow?.status === 'confirmed' && <p className="small"><span className="tag t-good">Shadow</span> {sundayWords(p.shadow.sunday)} with you</p>}
            {p.reflections.slice(0, 2).map((r, i) => <p key={i} className="small" style={{ borderLeft: '3px solid var(--mf-line)', paddingLeft: 'var(--mf-space-3)' }}>{p.first} reflected on <i>{r.step}</i>: “{r.body}” <span className="tiny muted">· {r.on}</span></p>)}
            {p.notes.some((n) => n.kind === 'feedback') && <div className="rows">{p.notes.filter((n) => n.kind === 'feedback').map((n) => (
              <p key={n.id} className="small"><span className="tiny muted">{n.by} · {n.on}{n.suggests ? ' · suggested a leader conversation' : ''}</span><br />{n.body}</p>
            ))}</div>}
            <form action={writeFeedback} className="stack-sm">
              {hidden('church', churchSlug)}{hidden('view', 'mentor')}{hidden('enrollment', p.enrollment)}
              <label htmlFor={`fb-${p.enrollment}`} className="m0">What went well, and what should {p.first} keep practising?</label>
              <textarea id={`fb-${p.enrollment}`} name="body" className="ta-short" />
              <label className="row small" style={{ fontWeight: 500, gap: 8 }}><input type="checkbox" name="suggest" /> I think {p.first} is ready for a conversation with their leader</label>
              <button className="btn sm self-start" type="submit">Save feedback</button>
            </form>
          </section>
        );
      })}
    </div>
  );
}

type LeaderData = {
  scheduled: Scheduled[];
  backgroundChecks: { person_id: string | null; name: string; status: string; status_at: string | null }[];
  ministries: { id: string; name: string; leader: string | null; safeguarding: boolean }[];
  people: Person[]; updates: { id: string; title: string; ministry: string; ministry_id: string; on: string; read: string[] }[];
  mentors: { id: string; name: string; ministry_id: string | null; load: number }[]; everyone: { id: string; name: string; ministry_ids: string[] }[];
  published: { id: string; label: string; ministry_id: string | null }[];
};

export function LeaderView({ churchSlug, ministry, data }: { churchSlug: string; ministry: string | null; data: LeaderData }) {
  const ids = (extra?: Record<string, string>) => <>{hidden('church', churchSlug)}{hidden('view', 'leader')}{ministry && hidden('ministry', ministry)}{extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</>;
  const serving = data.people.filter((p) => p.answer === 'accepted');
  const waiting = data.people.filter((p) => p.answer === null);
  const notNow = data.people.filter((p) => p.answer === 'declined' || p.answer === 'stepped_back');
  const suggested = serving.filter((p) => p.ready !== 'ready' && p.notes.some((n) => n.kind === 'feedback' && n.suggests));
  const stages = ['Belong', 'Understand', 'Equip', 'Experience', 'Serve', 'Grow'];
  const guarded = serving.filter((p) => p.needsSafeguarding);
  const encourage = serving.flatMap((p): [Person, string][] => {
    const heard = p.notes.some((n) => n.kind === 'encouragement');
    if (p.ready === 'ready' && !heard) return [[p, `${p.first} was just confirmed. Tell them you’re glad they’re on the team.`]];
    if (p.reachedRoleLessons && !heard) return [[p, `${p.first} reached the role lessons. A short note goes a long way.`]];
    return [];
  });
  const leaders = serving.filter((p) => p.interestedInLeading);

  return (
    <div style={{ display: 'grid', gap: 'var(--mf-space-5)' }}>
      <nav className="who-pick" aria-label="Ministry">
        <a className="btn sm" aria-current={!ministry ? 'page' : undefined} href={`/?church=${churchSlug}&view=leader`} style={!ministry ? { background: 'var(--mf-ink)', color: 'var(--mf-surface)' } : undefined}>All ministries</a>
        {data.ministries.map((m) => <a key={m.id} className="btn sm" href={`/?church=${churchSlug}&view=leader&ministry=${m.id}`} aria-current={ministry === m.id ? 'page' : undefined} style={ministry === m.id ? { background: 'var(--mf-ink)', color: 'var(--mf-surface)' } : undefined}>{m.name}{m.leader ? ` · ${m.leader}` : ''}</a>)}
      </nav>

      <Section id="ready" title="Ready for a conversation" meta={suggested.length ? `${suggested.length} waiting on you` : undefined} intro={<>Suggested by their mentor. You decide, after you talk.</>}>
        {suggested.length ? <div className="rows">{suggested.map((p) => {
          const open = p.needsSafeguarding ? p.safeguarding.filter((s) => s.status !== 'complete') : [];
          const fb = p.notes.find((n) => n.kind === 'feedback' && n.suggests);
          return (
            <div key={p.enrollment} className="stack-sm">
              <div className="person"><Avatar name={p.name} /><div><b>{p.name}</b><div className="small muted">{p.role}, {p.ministry}{fb ? ` · ${fb.by}: “${fb.body}”` : ''}</div></div>
                {open.length ? <span className="tag t-warn">Safeguarding not complete</span> : p.ready === 'not_yet' ? <span className="tag t-n">Not yet · {p.readyBy}</span> : <span />}</div>
              <details>
                <summary className="small">Record the conversation</summary>
                <form action={recordConversation} className="stack-sm mt-2">
                  {ids({ enrollment: p.enrollment })}
                  <p className="tiny muted">Your judgement after a real conversation, not a test result. The note is visible to you and {p.mentor ?? 'their mentor'}.</p>
                  <textarea name="note" aria-label={`Notes from your conversation with ${p.first}`} className="ta-short" />
                  <div className="row">
                    <button className="btn pri sm" name="decision" value="ready" type="submit" disabled={open.length > 0}>{p.first} is ready for a first Sunday</button>
                    <button className="btn sm" name="decision" value="not_yet" type="submit">Not yet</button>
                  </div>
                  {open.length > 0 && <p className="tiny text-caution">Ready waits for: {open.map((s) => ITEM[s.item].toLowerCase()).join(', ')}.</p>}
                </form>
              </details>
            </div>
          );
        })}</div> : <p className="empty">No one is waiting. Mentors will suggest people here.</p>}
      </Section>

      {data.backgroundChecks.length > 0 && <BackgroundChecks rows={data.backgroundChecks} />}
      {data.scheduled.length > 0 && <ScheduledToServe rows={data.scheduled} />}

      <Section id="lanes" title="Who you’re preparing" meta={`${serving.length} on a pathway`}>
        <div className="lane">
          {stages.map((s) => (
            <div key={s}><h4>{s}</h4>
              {serving.filter((p) => p.stage === s).map((p) => <span key={p.enrollment} className="chip"><b>{p.first}</b><br /><span className="muted">{p.role}</span></span>)}
              {!serving.some((p) => p.stage === s) && <span className="tiny muted">No one here right now</span>}
            </div>
          ))}
        </div>
        {(waiting.length > 0 || notNow.length > 0) && (
          <p className="small muted">
            {waiting.length > 0 && <>Waiting for an answer: {waiting.map((p) => p.first).join(', ')}. </>}
            {notNow.length > 0 && <>Said not right now: {notNow.map((p) => `${p.first}${p.answered_on ? ` (${p.answered_on})` : ''}`).join(', ')}. You can ask again another time.</>}
          </p>
        )}
      </Section>

      {guarded.length > 0 && (
        <Section id="safeguarding" title="Safeguarding" meta="Required, separate from learning" intro={<>Background checks come from Planning Center and are never decided here. You record the signed policy and the in-person training, with your name and the date. Lessons finished don’t change any of these.</>}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Volunteer</th>{Object.values(ITEM).map((t) => <th key={t}>{t}</th>)}</tr></thead>
              <tbody>{guarded.map((p) => (
                <tr key={p.enrollment}><td><b>{p.name}</b></td>
                  {p.safeguarding.map((s) => (
                    <td key={s.item}>
                      {s.status === 'complete' ? <span className="tag t-good">Complete</span> : s.status === 'pending' ? <span className="tag t-warn">In progress</span> : <span className="tag t-n">Not started</span>}
                      {s.status === 'complete' && <div className="tiny muted">{s.source === 'planning_center' ? 'Planning Center' : s.by} · {s.on}</div>}
                      {s.status !== 'complete' && s.item === 'background_check' && <div className="tiny muted">Waiting on Planning Center</div>}
                      {s.status !== 'complete' && s.item !== 'background_check' && (
                        <form action={markSafeguarding} className="mt-1">{ids({ person: p.person_id, item: s.item })}<button className="btn sm" type="submit">Mark complete</button></form>
                      )}
                    </td>
                  ))}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Section>
      )}

      <Section id="shadow" title="Shadowing coming up">
        {serving.some((p) => p.shadow) && <div className="rows">{serving.filter((p) => p.shadow).sort((a, b) => a.shadow!.sunday.localeCompare(b.shadow!.sunday)).map((p) => (
          <div key={p.enrollment} className="person"><Avatar name={p.name} /><div><b>{p.name}</b><div className="small muted">{sundayWords(p.shadow!.sunday)}{p.mentor ? ` · with ${p.mentor.split(' ')[0]}` : ''}</div></div>
            <span className={`tag ${p.shadow!.status === 'confirmed' ? 't-good' : p.shadow!.status === 'requested' ? 't-warn' : 't-n'}`}>{p.shadow!.status === 'confirmed' ? 'Confirmed' : p.shadow!.status === 'requested' ? 'Waiting on mentor' : 'Picking another'}</span></div>
        ))}</div>}
        {!serving.some((p) => p.shadow) && <p className="empty">None scheduled.</p>}
      </Section>

      <div className="grid2">
        <Section id="enc" title="Encourage someone">
          {encourage.length ? <div className="rows">{encourage.map(([p, why]) => (
            <details key={p.enrollment}>
              <summary className="small">{why}</summary>
              <form action={writeEncouragement} className="stack-sm mt-2">
                {ids({ enrollment: p.enrollment })}
                <textarea name="body" aria-label={`A note to ${p.first}`} defaultValue={`${p.first}, thank you.`} className="ta-short" />
                <button className="btn sm self-start" type="submit">Save note</button>
              </form>
            </details>
          ))}</div> : <p className="empty">Everyone has heard from you recently.</p>}
        </Section>
        <Section id="fut" title="Future leaders">
          {leaders.length ? <div className="rows">{leaders.map((p) => <div key={p.enrollment} className="person"><Avatar name={p.name} /><div><b>{p.name}</b><div className="small muted">Said they might be interested in helping others start</div></div><span className="tag t-teal">Talk soon</span></div>)}</div>
            : <p className="empty">No one has raised their hand yet.</p>}
        </Section>
      </div>

      <Section id="mentors" title="Mentors" meta={`${serving.length} ${serving.length === 1 ? 'person' : 'people'}`}>
        {serving.some((p) => p.ready !== 'ready') && <div className="rows">{serving.filter((p) => p.ready !== 'ready').map((p) => (
          <form key={p.enrollment} action={changeMentor} className="row between">
            {ids({ enrollment: p.enrollment })}
            <span><b>{p.name}</b> <span className="small muted">· {p.stage}</span></span>
            <span className="row gap-2">
              <select name="mentor" aria-label={`Mentor for ${p.first}`} defaultValue={p.mentor_id ?? ''} className="w-auto">
                <option value="">No mentor yet</option>
                {data.mentors.filter((m) => !m.ministry_id || m.ministry_id === p.ministry_id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <button className="btn sm" type="submit">Save</button>
            </span>
          </form>
        ))}</div>}
        {!serving.some((p) => p.ready !== 'ready') && <p className="empty">Nobody preparing right now.</p>}
      </Section>

      <Section id="updates" title="Procedure updates" meta={data.updates.length ? `${data.updates.length} published` : undefined}>
        {data.updates.length > 0 && <div className="rows">{data.updates.map((u) => {
          const serve = data.people.filter((p) => p.ministry_id === u.ministry_id && p.answer === 'accepted').map((p) => p.first);
          const waitingOn = serve.filter((n) => !u.read.includes(n));
          return <p key={u.id} className="small"><b>{u.title}</b> <span className="muted">· {u.ministry} · {u.on}</span><br />Read by {u.read.join(', ') || 'no one yet'}. Waiting: {waitingOn.join(', ') || 'no one'}.</p>;
        })}</div>}
        {!data.updates.length && <p className="empty">No updates yet.</p>}
        <form action={publishUpdate} className="stack-sm divided">
          {ids()}
          <label htmlFor="ut" className="m0">Publish an update to people serving</label>
          <div className="row">
            <select name="for" aria-label="Ministry" defaultValue={ministry ?? data.ministries[0]?.id} className="w-auto">{data.ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            <input id="ut" type="text" name="title" placeholder="e.g. Side doors now staffed until 10 minutes after start" className="grow" />
            <button className="btn sm" type="submit">Publish</button>
          </div>
        </form>
      </Section>

      {data.published.length > 0 && (
        <Section id="invite" title="Invite someone by name">
          <InviteForm action={invite} hiddenFields={ids()} ministries={data.ministries} people={data.everyone} pathways={data.published} mentors={data.mentors} initialMinistry={ministry} />
        </Section>
      )}
    </div>
  );
}

// Volunteer: a procedure update to acknowledge.
export function UpdateBanner({ churchSlug, u }: { churchSlug: string; u: { id: string; title: string; ministry: string; on: string; record_id?: string | null } }) {
  return (
    <form action={acknowledgeUpdate} className="journey card pad" style={{ display: 'grid', gap: 'var(--mf-space-2)', borderColor: 'var(--mf-caution)' }}>
      {hidden('church', churchSlug)}{hidden('view', 'volunteer')}{hidden('update', u.id)}
      <p className="eyebrow text-caution">Procedure update · {u.ministry} · {u.on}</p>
      <b>{u.title}</b>
      {u.record_id && <a className="small" href={`/knowledge/${u.record_id}?church=${churchSlug}`}>Read what it says now</a>}
      <button className="btn sm self-start" type="submit">I’ve read this</button>
    </form>
  );
}

// Admin: who reads mentor feedback (MF-017 criterion).
export function NoteReadersCard({ churchSlug, readers }: { churchSlug: string; readers: string[] }) {
  const ROLES: [string, string][] = [['volunteer', 'The volunteer it’s about'], ['mentor', 'Their mentor'], ['ministry_leader', 'Their ministry leader'], ['staff', 'Staff'], ['church_admin', 'Church admins']];
  return (
    <Section id="notes" title="Who reads mentor feedback" intro={<>The person who wrote it always can. Choose who else does.</>}>
      <form action={setNoteReaders} className="stack-sm">
        {hidden('church', churchSlug)}{hidden('view', 'admin')}
        {ROLES.map(([k, label]) => <label key={k} className="row small" style={{ fontWeight: 500, gap: 8, margin: 0 }}><input type="checkbox" name={k} defaultChecked={readers.includes(k)} /> {label}</label>)}
        <button className="btn sm self-start" type="submit">Save</button>
      </form>
    </Section>
  );
}

// 0034: for the safeguarding lead only. Planning Center's own words for the result; follow up there.
const CHECK: Record<string, [string, string]> = { needs_review: ['Needs review', 't-warn'], complete_not_clear: ['Not clear', 't-bad'], manual_not_clear: ['Not clear', 't-bad'] };
function BackgroundChecks({ rows }: { rows: { person_id: string | null; name: string; status: string; status_at: string | null }[] }) {
  return (
    <Section id="background-checks" title="Background checks that need you" meta={`${rows.length}`}
      intro={<>Only you see these, as the church’s safeguarding lead. Everyone else, the person included, sees that it’s with you. Follow up in Planning Center.</>}>
      <div className="rows">
        {rows.map((r) => { const [label, tone] = CHECK[r.status] ?? [r.status, 't-n']; return (
          <div key={`${r.person_id ?? r.name}`} className="person">
            <Avatar name={r.name} />
            <div><b>{r.name}</b>{r.status_at && <div className="small muted"><LocalTime iso={r.status_at} date /></div>}</div>
            <span className={`tag ${tone}`}>{label}</span>
          </div>
        ); })}
      </div>
    </Section>
  );
}

// MF-032: who Planning Center has scheduled, and where each person is with that role. Plain states in a fixed
// order (date, ministry, role, name), never a score or a ranking.
const READINESS: Record<Scheduled['readiness'], [string, string]> = {
  ready: ['Ready', 't-good'], not_yet: ['Not yet', 't-warn'], on_pathway: ['On the pathway', 't-n'], no_pathway: ['No pathway yet', 't-warn'],
};
const ANSWER: Record<Scheduled['schedule_status'], string> = { confirmed: 'Confirmed', unconfirmed: 'Not answered', declined: 'Declined' };

function ScheduledToServe({ rows }: { rows: Scheduled[] }) {
  const days = [...new Map(rows.map((r) => [r.starts_at.slice(0, 10), r.starts_at])).values()];
  const needs = rows.filter((r) => r.readiness !== 'ready' && r.schedule_status !== 'declined').length;
  return (
    <Section id="scheduled" title="Scheduled to serve" meta={needs ? `${needs} not ready yet` : 'Everyone ready'}
      intro={<>From Planning Center, the next four weeks: where each person is with the role they’re scheduled in. Ready means you or another leader said so after a conversation.</>}>
      {days.map((d) => (
        <div key={d} className="stack-sm">
          <p className="eyebrow m0"><LocalTime iso={d} date /></p>
          <div className="rows">
            {rows.filter((r) => r.starts_at.slice(0, 10) === d.slice(0, 10)).map((r) => {
              const [label, tone] = READINESS[r.readiness];
              return (
                <div key={`${r.person_id}-${r.role_name}`} className="person">
                  <Avatar name={r.person_name} />
                  <div><b>{r.person_name}</b><div className="small muted">{r.role_name}, {r.ministry_name} · {ANSWER[r.schedule_status]}</div></div>
                  <span className="row">
                    {r.safeguarding_open && <span className="tag t-bad">Safeguarding not complete</span>}
                    <span className={`tag ${tone}`}>{label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </Section>
  );
}
