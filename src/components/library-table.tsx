'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type { LibraryRow } from '@/lib/knowledge';

// The library table with filters: words in the title, ministry, kind of document and status. Filters are remembered
// per church in this browser, so they survive approving something and coming back.
const CATEGORY_WORDS: Record<string, string> = {
  belief: 'Belief', culture: 'Culture', operational: 'Operations', safeguarding: 'Safeguarding', emergency: 'Emergency', reference: 'Reference',
};
const today = () => new Date().toISOString().slice(0, 10);
const STATUSES: [string, string, (r: LibraryRow) => boolean][] = [
  ['waiting', 'Waiting for review', (r) => r.open_status === 'in_review'],
  ['not_approved', 'Not yet approved', (r) => !r.archived && !r.live_revision],
  ['approved', 'Approved', (r) => !r.archived && !!r.live_revision],
  ['draft', 'Draft in progress', (r) => r.open_status === 'draft'],
  ['due', 'Review due', (r) => !!r.next_review_on && r.next_review_on <= today()],
  ['starter', 'From a starter template', (r) => r.starter],
  ['included', 'Included in pathways automatically', (r) => !!r.included_in?.length],
  ['archived', 'Archived', (r) => r.archived],
];
type Filters = { q: string; ministry: string; kind: string; status: string };
const NONE: Filters = { q: '', ministry: '', kind: '', status: '' };

function Status({ row }: { row: LibraryRow }) {
  if (row.archived) return <span className="tag t-n">Archived</span>;
  return (
    <span className="row" style={{ gap: 6 }}>
      {row.live_revision ? <span className="tag t-good">Approved</span> : <span className="tag t-n">Not yet approved</span>}
      {row.starter && !row.live_revision && <span className="tag t-warn">Starter</span>}
      {row.open_status === 'in_review' && <span className="tag t-warn">Waiting for review</span>}
      {row.open_status === 'draft' && <span className="tag t-teal">Draft in progress</span>}
      {row.next_review_on && row.next_review_on <= today() && <span className="tag t-bad">Review due</span>}
      {row.included_in?.map((m) => <span key={m} className="tag t-teal">{m === 'church-wide' ? 'In every pathway' : `In every ${m} pathway`}</span>)}
    </span>
  );
}

export function LibraryTable({ churchSlug, rows }: { churchSlug: string; rows: LibraryRow[] }) {
  const key = `mf-library-filters:${churchSlug}`;
  const [f, setF] = useState<Filters>(NONE);
  useEffect(() => { try { const s = localStorage.getItem(key); if (s) setF({ ...NONE, ...JSON.parse(s) }); } catch { /* storage unavailable */ } }, [key]);
  const set = (patch: Partial<Filters>) => setF((old) => { const next = { ...old, ...patch }; try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* ignore */ } return next; });

  const ministries = useMemo(() => [...new Set(rows.map((r) => r.ministry).filter(Boolean) as string[])].sort(), [rows]);
  const kinds = useMemo(() => Object.keys(CATEGORY_WORDS).filter((k) => rows.some((r) => r.category === k)), [rows]);
  const shown = rows.filter((r) => {
    if (f.q && !r.title.toLowerCase().includes(f.q.trim().toLowerCase())) return false;
    if (f.ministry === '__church' ? r.ministry !== null : f.ministry && r.ministry !== f.ministry) return false;
    if (f.kind && r.category !== f.kind) return false;
    const st = STATUSES.find(([k]) => k === f.status);
    if (st && !st[2](r)) return false;
    return true;
  });
  const filtered = f.q || f.ministry || f.kind || f.status;

  if (!rows.length) return <p className="empty" style={{ margin: '0 22px 22px' }}>No documents yet. Start with the one volunteers ask about most.</p>;
  return (
    <>
      <div className="lib-filters" role="search" aria-label="Filter documents">
        <input type="search" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search titles" aria-label="Search titles" />
        <select value={f.ministry} onChange={(e) => set({ ministry: e.target.value })} aria-label="Ministry">
          <option value="">Every ministry</option><option value="__church">Church-wide</option>
          {ministries.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select value={f.kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Kind of document">
          <option value="">Every kind</option>
          {kinds.map((k) => <option key={k} value={k}>{CATEGORY_WORDS[k]}</option>)}
        </select>
        <select value={f.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <span className="small muted" aria-live="polite">{shown.length} of {rows.length}</span>
        {filtered && <button type="button" className="btn sm" onClick={() => set(NONE)}>Clear</button>}
      </div>
      {shown.length ? (
        <div style={{ overflowX: 'auto', padding: '0 22px 12px' }}>
          <table>
            <thead><tr><th>Document</th><th>Ministry</th><th>Status</th><th>Last revised</th><th>Owner</th></tr></thead>
            <tbody>
              {shown.map((r) => (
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
      ) : <p className="empty" style={{ margin: '0 22px 22px' }}>Nothing matches these filters. <button type="button" className="btn sm" onClick={() => set(NONE)}>Clear filters</button></p>}
    </>
  );
}
