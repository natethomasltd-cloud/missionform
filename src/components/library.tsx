import Link from 'next/link';
import type { LibraryRow } from '@/lib/knowledge';
import { CATEGORY_WORDS } from '@/lib/knowledge';
import { createRecord } from '@/app/knowledge/actions';

// The prototype's "Ministry Knowledge library" card (Administrator view), on live data:
// Document · Ministry · Status · Last revised · Owner, plus what's waiting and what's due for review.

const today = () => new Date().toISOString().slice(0, 10);

function Status({ row }: { row: LibraryRow }) {
  if (row.archived) return <span className="tag t-n">Archived</span>;
  return (
    <span className="row" style={{ gap: 6 }}>
      {row.live_revision ? <span className="tag t-good">Approved</span> : <span className="tag t-n">Not yet approved</span>}
      {row.starter && !row.live_revision && <span className="tag t-warn">Starter</span>}
      {row.open_status === 'in_review' && <span className="tag t-warn">Waiting for review</span>}
      {row.open_status === 'draft' && <span className="tag t-teal">Draft in progress</span>}
      {row.next_review_on && row.next_review_on <= today() && <span className="tag t-bad">Review due</span>}
    </span>
  );
}

export function KnowledgeLibrary({ churchSlug, rows, canEdit, ministries, churchWide }: {
  churchSlug: string; rows: LibraryRow[]; canEdit: boolean; ministries: { id: string; name: string }[]; churchWide: boolean;
}) {
  const waiting = rows.filter((r) => r.open_status === 'in_review').length;
  return (
    <div className="card">
      <div className="pad">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>Ministry Knowledge library</h3>
          {waiting > 0 && <span className="tag t-warn">{waiting} waiting for review</span>}
        </div>
        <p className="small muted" style={{ marginTop: 4 }}>Only approved documents are used in lessons and answers. Every change keeps a revision history.</p>
      </div>
      {rows.length ? (
        <div style={{ overflowX: 'auto', padding: '0 22px 12px' }}>
          <table>
            <thead><tr><th>Document</th><th>Ministry</th><th>Status</th><th>Last revised</th><th>Owner</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/knowledge/${r.id}?church=${churchSlug}`}><b>{r.title}</b></Link><div className="tiny muted">{CATEGORY_WORDS[r.category]}</div></td>
                  <td>{r.ministry ?? 'Church-wide'}</td>
                  <td><Status row={r} /></td>
                  <td>{r.live_revision ? `Revision ${r.live_revision} · ${r.live_on}` : '—'}</td>
                  <td>{r.owner ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="empty" style={{ margin: '0 22px 22px' }}>No documents yet. Start with the one volunteers ask about most.</p>}
      {canEdit && (
        <form action={createRecord} className="pad" style={{ borderTop: '1px solid var(--line)', display: 'grid', gap: 12 }}>
          <input type="hidden" name="church" value={churchSlug} />
          <label htmlFor="kt" style={{ margin: 0 }}>Start a new document</label>
          <div className="row" style={{ alignItems: 'end' }}>
            <div style={{ flex: '2 1 240px' }}><input type="text" id="kt" name="title" placeholder="e.g. Severe weather during a service" required /></div>
            <div style={{ flex: '1 1 150px' }}>
              <select name="category" aria-label="Kind of document" defaultValue="operational">
                {Object.entries(CATEGORY_WORDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <select name="ministry" aria-label="Ministry" defaultValue={churchWide ? '' : ministries[0]?.id}>
                {churchWide && <option value="">Church-wide</option>}
                {ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <button className="btn pri sm" type="submit">Start draft</button>
          </div>
        </form>
      )}
    </div>
  );
}
