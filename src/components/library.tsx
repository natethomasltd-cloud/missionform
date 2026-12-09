import type { ApproveAllSummary, LibraryRow } from '@/lib/knowledge';
import { CATEGORY_WORDS } from '@/lib/knowledge';
import { approveAll, createRecord } from '@/app/knowledge/actions';
import { LibraryTable } from './library-table';

// The prototype's "Ministry Knowledge library" card (Administrator view), on live data:
// Document · Ministry · Status · Last revised · Owner, plus what's waiting and what's due for review.


// MF-D-30: one decision for everything waiting for this approver. Safety documents and documents with [blanks]
// still in them are held back unless the approver ticks to include them.
function ApproveAll({ churchSlug, s }: { churchSlug: string; s: ApproveAllSummary }) {
  const total = s.ready + s.blanks + s.sensitive;
  if (!total) return null;
  return (
    <form action={approveAll} className="pad" style={{ borderTop: '1px solid var(--line)', display: 'grid', gap: 10, background: 'var(--mf-surface-2, transparent)' }}>
      <input type="hidden" name="church" value={churchSlug} />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{total} {total === 1 ? 'document is' : 'documents are'} waiting for your approval</b>
        <button className="btn pri sm" type="submit">Approve all</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Each one is approved in your name with today’s date, the same as approving it on its own page.{s.ready ? ` ${s.ready} ${s.ready === 1 ? 'is' : 'are'} ready to go.` : ''}</p>
      {s.blanks > 0 && <label className="small" style={{ margin: 0, fontWeight: 500 }}><input type="checkbox" name="blanks" /> Also approve {s.blanks === 1 ? 'the 1 that still has' : `the ${s.blanks} that still have`} [blanks] in {s.blanks === 1 ? 'it' : 'them'}. Volunteers will see the brackets until someone fills them in.</label>}
      {s.sensitive > 0 && <label className="small" style={{ margin: 0, fontWeight: 500 }}><input type="checkbox" name="sensitive" /> Also approve the {s.sensitive} safeguarding and emergency {s.sensitive === 1 ? 'document' : 'documents'}. I’ve read {s.sensitive === 1 ? 'it' : 'them'}.</label>}
    </form>
  );
}

export function KnowledgeLibrary({ churchSlug, rows, canEdit, ministries, churchWide, approveAll: summary }: {
  churchSlug: string; rows: LibraryRow[]; canEdit: boolean; ministries: { id: string; name: string }[]; churchWide: boolean; approveAll: ApproveAllSummary;
}) {
  const waiting = rows.filter((r) => r.open_status === 'in_review').length;
  return (
    <div className="card" id="library">
      <div className="pad">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>Ministry Knowledge library</h3>
          {waiting > 0 && <span className="tag t-warn">{waiting} waiting for review</span>}
        </div>
        <p className="small muted" style={{ marginTop: 4 }}>Only approved documents are used in lessons and answers. Every change keeps a revision history.</p>
      </div>
      <ApproveAll churchSlug={churchSlug} s={summary} />
      <LibraryTable churchSlug={churchSlug} rows={rows} />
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
