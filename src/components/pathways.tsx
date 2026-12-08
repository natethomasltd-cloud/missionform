import Link from 'next/link';
import type { PathwayVersion } from '@/lib/pathways';
import { buildPathway, publishPathway } from '@/app/pathways/actions';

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
