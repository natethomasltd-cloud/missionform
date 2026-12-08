import Link from 'next/link';
import type { Enrollment, PathwayVersion, Step } from '@/lib/pathways';
import { buildPathway, enrollPerson, markDone, publishPathway } from '@/app/pathways/actions';

const STATUS: Record<string, [string, string]> = { draft: ['Draft', 't-teal'], published: ['Published', 't-good'], archived: ['Archived', 't-n'] };
const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;

// Administrator: build pathways from adopted templates, check them, publish them.
export function PathwaysAdminCard({ churchSlug, versions, adopted, roles, canBuild }: {
  churchSlug: string; versions: PathwayVersion[]; canBuild: boolean;
  adopted: { version_id: string; family: string; title: string; ministry_id: string | null }[];
  roles: { id: string; name: string; ministry_id: string; ministry: string }[];
}) {
  const foundations = adopted.find((a) => a.family === 'church_wide');
  const ministryTemplates = adopted.filter((a) => a.family !== 'church_wide');
  return (
    <div className="card" id="pathways">
      <div className="pad">
        <h3>Pathways</h3>
        <p className="small muted" style={{ marginTop: 4 }}>Build a pathway from a template you’ve adopted, check its stages, then publish it. Everyone starts with your church-wide foundations; nobody repeats them for a second team. Changing a published pathway makes a new version; people already on it keep theirs.</p>
      </div>
      <div className="list" style={{ padding: '0 22px 12px' }}>
        {versions.length === 0 && <p className="muted small">No pathways yet.</p>}
        {versions.map((v) => (
          <div key={v.id} style={{ display: 'grid', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span><Link href={`/pathways/${v.pathway_id}?church=${churchSlug}`}><b>{v.pathway}</b></Link> <span className="muted small">· version {v.version}{v.is_foundation ? ' · foundation' : v.role ? ` · ${v.role}${v.ministry ? `, ${v.ministry}` : ''}` : ''}</span></span>
              <span className="row" style={{ gap: 6 }}><span className={`tag ${STATUS[v.status][1]}`}>{STATUS[v.status][0]}</span>{v.enrolled > 0 && <span className="tag t-n">{v.enrolled} on it</span>}</span>
            </div>
            <p className="tiny">{v.stages.map((s) => `${s.name} (${s.steps})`).join(' → ')}</p>
            {canBuild && v.status === 'draft' && (
              <form action={publishPathway}>{hidden('church', churchSlug)}{hidden('version', v.id)}<button className="btn pri sm" type="submit">Publish {v.pathway}</button></form>
            )}
          </div>
        ))}
      </div>
      {canBuild && (
        <div className="pad" style={{ borderTop: '1px solid var(--line)', display: 'grid', gap: 12 }}>
          {!foundations ? <p className="small muted">Adopt the Church-wide foundations template first.</p> : (
            <form action={buildPathway} className="row">{hidden('church', churchSlug)}{hidden('template', foundations.version_id)}
              <button className="btn sm" type="submit">{versions.some((v) => v.is_foundation) ? 'Start a new version of the foundations' : 'Build the foundations pathway'}</button></form>
          )}
          {ministryTemplates.map((t) => (
            <form key={t.version_id} action={buildPathway} className="row">{hidden('church', churchSlug)}{hidden('template', t.version_id)}
              <select name="role" aria-label={`Serving role for ${t.title}`} required defaultValue="" style={{ maxWidth: 280 }}>
                <option value="" disabled>{t.title}: for which role?</option>
                {roles.filter((r) => !t.ministry_id || r.ministry_id === t.ministry_id).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.ministry})</option>)}
              </select>
              <button className="btn sm" type="submit">Build {t.title} pathway</button>
            </form>
          ))}
        </div>
      )}
    </div>
  );
}

// Ministry leader: who is on which pathway, the stage they're in, and putting someone on a pathway.
export function PeopleOnPathwaysCard({ churchSlug, enrollments, published, people }: {
  churchSlug: string; enrollments: Enrollment[]; published: { id: string; label: string }[]; people: { id: string; name: string }[];
}) {
  return (
    <div className="card" id="people">
      <div className="pad"><h3>People on pathways</h3><p className="small muted" style={{ marginTop: 4 }}>Where each person is, by stage. Readiness is your call, after a conversation.</p></div>
      {enrollments.length ? (
        <div style={{ overflowX: 'auto', padding: '0 22px 12px' }}>
          <table>
            <thead><tr><th>Person</th><th>Pathway</th><th>Stage</th><th>Next step</th><th>Mentor</th></tr></thead>
            <tbody>{enrollments.map((e) => (
              <tr key={e.id}><td><b>{e.person}</b><div className="tiny muted">since {e.started}</div></td><td>{e.pathway} <span className="tiny muted">v{e.version}</span></td>
                <td>{e.stage ?? <span className="tag t-good">All steps done</span>}</td><td>{e.next ?? '—'}</td><td>{e.mentor ?? '—'}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="empty" style={{ margin: '0 22px 22px' }}>Nobody is on a pathway yet.</p>}
      {published.length > 0 && (
        <form action={enrollPerson} className="pad" style={{ borderTop: '1px solid var(--line)', display: 'grid', gap: 12 }}>
          {hidden('church', churchSlug)}
          <label style={{ margin: 0 }}>Put someone on a pathway</label>
          <div className="row" style={{ alignItems: 'end' }}>
            <div style={{ flex: '1 1 160px' }}><select name="person" aria-label="Person" required defaultValue=""><option value="" disabled>Person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div style={{ flex: '1 1 200px' }}><select name="version" aria-label="Pathway" required defaultValue={published[0].id}>{published.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
            <div style={{ flex: '1 1 160px' }}><select name="mentor" aria-label="Mentor" defaultValue=""><option value="">No mentor yet</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <button className="btn pri sm" type="submit">Add</button>
          </div>
        </form>
      )}
    </div>
  );
}

// Volunteer: a plain list of their journey from the engine. The prototype's phone journey replaces this in MF-016.
export function JourneyList({ churchSlug, journeys, preview = false }: { churchSlug: string; journeys: { id: string; pathway: string; steps: Step[] }[]; preview?: boolean }) {
  if (!journeys.length) return <p className="empty">You’re not on a pathway yet. A ministry leader will add you when you start serving.</p>;
  return (
    <>{journeys.map((j) => {
      const stages = [...new Map(j.steps.map((s) => [`${s.source}:${s.stage_key}`, s.stage_name])).entries()];
      return (
        <section key={j.id} className="card pad" style={{ display: 'grid', gap: 14 }}>
          <h3>{j.pathway}</h3>
          {stages.map(([k, name]) => (
            <div key={k}>
              <p className="eyebrow">{name}</p>
              <div className="list">{j.steps.filter((s) => `${s.source}:${s.stage_key}` === k).map((s) => (
                <div key={`${s.source_enrollment}:${s.activity_key}`} className="row" style={{ justifyContent: 'space-between' }}>
                  <span className={s.state === 'locked' ? 'muted' : ''}>{s.record_id && s.state !== 'locked' && !preview ? <Link href={`/knowledge/${s.record_id}?church=${churchSlug}`}>{s.title}</Link> : s.title}</span>
                  {s.state === 'done' ? <span className="tag t-good">Done</span>
                    : s.state === 'locked' ? <span className="tag t-n">Later</span>
                    : s.recorder === 'self' && preview ? <span className="btn sm" aria-disabled="true">Mark done</span>
                    : s.recorder === 'self' ? <form action={markDone}>{hidden('church', churchSlug)}{hidden('enrollment', s.source_enrollment)}{hidden('activity', s.activity_key)}<button className="btn sm" type="submit">Mark done</button></form>
                    : <span className="tag t-teal">{s.recorder === 'mentor' ? 'With your mentor' : 'With your leader'}</span>}
                </div>
              ))}</div>
            </div>
          ))}
        </section>
      );
    })}</>
  );
}
