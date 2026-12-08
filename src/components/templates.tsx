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
      <div className="pad">
        <h3>Starter templates</h3>
        <p className="small muted" style={{ marginTop: 4 }}>Ready-made lessons to start from. Adopting one makes them your church’s own documents, waiting for your named approvers. Fill in anything in [brackets] before approving.</p>
      </div>
      <div className="list" style={{ padding: '0 22px 12px' }}>
        {rows.map((t) => (
          <div key={t.version_id} style={{ display: 'grid', gap: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span><b>{t.title}</b> <span className="muted small">· version {t.version}</span></span>
              {t.adopted_at ? <span className="tag t-good">Adopted {t.adopted_at.slice(0, 10)}{t.adopted_ministry ? ` · ${t.adopted_ministry}` : ''}</span> : <span className="tag t-n">Not adopted</span>}
            </div>
            <p className="small muted">{t.description}</p>
            <p className="tiny">{t.documents.map((d) => `${d.title} (${CATEGORY_WORDS[d.category]})`).join(' · ')}</p>
            {canAdopt && !t.adopted_at && (
              <form action={adoptTemplate} className="row">
                <input type="hidden" name="church" value={churchSlug} /><input type="hidden" name="version" value={t.version_id} />
                {t.needs_ministry && (
                  <select name="ministry" aria-label={`Ministry for ${t.title}`} required defaultValue="" style={{ maxWidth: 260 }}>
                    <option value="" disabled>For which ministry?</option>
                    {ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                )}
                <button className="btn pri sm" type="submit">Adopt {t.title}</button>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
