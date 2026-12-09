import type { StarterTemplate } from '@/lib/knowledge';
import { CATEGORY_WORDS } from '@/lib/knowledge';
import { adoptTemplate } from '@/app/knowledge/actions';

// MF-012: MissionForm's starter templates. Adopting copies each lesson into the church's own knowledge, in review;
// none of it reaches volunteers until the church's named approvers approve it.
export function TemplatesCard({ churchSlug, rows, canAdopt, ministries }: {
  churchSlug: string; rows: StarterTemplate[]; canAdopt: boolean; ministries: { id: string; name: string }[];
}) {
  return (
    <div className="card" id="templates">
      <div className="sec-top">
        <div className="sec-head"><h3>Starter templates</h3><span className="meta">{rows.filter((t) => t.adopted_at).length} of {rows.length} adopted</span></div>
        <p className="sec-intro">Ready-made lessons to start from. Adopting one makes them your church’s own documents, waiting for your named approvers. Fill in anything in [brackets] before approving.</p>
      </div>
      <div className="rows sec-body">
        {rows.map((t) => (
          <div key={t.version_id} className="stack-sm">
            <div className="row-split">
              <b>{t.title}</b>
              {t.adopted_at ? <span className="tag t-good">Adopted{t.adopted_ministry ? ` · ${t.adopted_ministry}` : ''}</span> : <span className="tag t-n">Not adopted</span>}
            </div>
            <details className="more">
              <summary>{t.documents.length} lessons · version {t.version}</summary>
              <p className="small muted mt-2">{t.description}</p>
              <p className="tiny mt-1">{t.documents.map((d) => `${d.title} (${CATEGORY_WORDS[d.category]})`).join(' · ')}</p>
            </details>
            {canAdopt && !t.adopted_at && (
              <form action={adoptTemplate} className="form-row">
                <input type="hidden" name="church" value={churchSlug} /><input type="hidden" name="version" value={t.version_id} />
                {t.needs_ministry && (
                  <select name="ministry" aria-label={`Ministry for ${t.title}`} required defaultValue="">
                    <option value="" disabled>For which ministry?</option>
                    {ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                )}
                <button className="btn sm" type="submit" aria-label={`Adopt ${t.title}`}>Adopt</button>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
