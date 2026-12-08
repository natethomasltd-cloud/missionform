import type { ApproverRow } from '@/lib/knowledge';
import { CATEGORY_WORDS } from '@/lib/knowledge';
import { nameApprover, revokeApprover } from '@/app/knowledge/actions';

// F-07: the church names who approves each kind of knowledge. Members can see the list; admins change it.
export function ApproversCard({ churchSlug, rows, isAdmin, people, ministries }: {
  churchSlug: string; rows: ApproverRow[]; isAdmin: boolean;
  people: { id: string; name: string }[]; ministries: { id: string; name: string }[];
}) {
  const kinds = Object.keys(CATEGORY_WORDS);
  return (
    <div className="card" id="approvers">
      <div className="pad">
        <h3>Who approves what</h3>
        <p className="small muted" style={{ marginTop: 4 }}>Nothing reaches volunteers until someone named here approves it. Sending a revision back is their call too.</p>
      </div>
      <div style={{ overflowX: 'auto', padding: '0 22px 12px' }}>
        <table>
          <thead><tr><th>Kind of document</th><th>Approver</th><th>Covers</th>{isAdmin && <th><span className="sr-only">Remove</span></th>}</tr></thead>
          <tbody>
            {kinds.map((k) => {
              const named = rows.filter((r) => r.category === k);
              if (!named.length) return (
                <tr key={k}><td><b>{CATEGORY_WORDS[k]}</b></td><td colSpan={isAdmin ? 3 : 2}><span className="tag t-warn">Nobody named yet</span></td></tr>
              );
              return named.map((r, i) => (
                <tr key={r.id}>
                  <td>{i === 0 && <b>{CATEGORY_WORDS[k]}</b>}</td>
                  <td>{r.person}</td>
                  <td>{r.ministry ?? 'Whole church'}</td>
                  {isAdmin && <td style={{ textAlign: 'right' }}>
                    <form action={revokeApprover}><input type="hidden" name="church" value={churchSlug} /><input type="hidden" name="approver" value={r.id} />
                      <button className="btn sm" type="submit" aria-label={`Remove ${r.person} as ${CATEGORY_WORDS[k].toLowerCase()} approver`}>Remove</button></form>
                  </td>}
                </tr>
              ));
            })}
          </tbody>
        </table>
      </div>
      {isAdmin && (
        <form action={nameApprover} className="pad" style={{ borderTop: '1px solid var(--line)', display: 'grid', gap: 12 }}>
          <input type="hidden" name="church" value={churchSlug} />
          <label style={{ margin: 0 }}>Name an approver</label>
          <div className="row" style={{ alignItems: 'end' }}>
            <div style={{ flex: '1 1 160px' }}><select name="person" aria-label="Person" required defaultValue="">
              <option value="" disabled>Person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div style={{ flex: '1 1 150px' }}><select name="category" aria-label="Kind of document" defaultValue="belief">
              {kinds.map((k) => <option key={k} value={k}>{CATEGORY_WORDS[k]}</option>)}</select></div>
            <div style={{ flex: '1 1 150px' }}><select name="ministry" aria-label="Covers" defaultValue="">
              <option value="">Whole church</option>{ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
            <button className="btn pri sm" type="submit">Name approver</button>
          </div>
        </form>
      )}
    </div>
  );
}
