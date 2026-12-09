'use client';
import { useMemo, useState, type ReactNode } from 'react';

// Invite someone by name (MF-017, refined 8 Dec 2026): ministry first, then the person (that ministry's people
// first, everyone else below, since someone new usually isn't on the team yet), then one or more of that ministry's
// pathways, then a mentor from that ministry, the least busy first. The church-wide foundations are shared, so a
// person starting two roles never does them twice.
type Ministry = { id: string; name: string };
type Person = { id: string; name: string; ministry_ids: string[] };
type Pathway = { id: string; label: string; ministry_id: string | null };
type Mentor = { id: string; name: string; ministry_id: string | null; load: number };

export function InviteForm({ action, hiddenFields, ministries, people, pathways, mentors, initialMinistry }: {
  action: (form: FormData) => void | Promise<void>; hiddenFields: ReactNode;
  ministries: Ministry[]; people: Person[]; pathways: Pathway[]; mentors: Mentor[]; initialMinistry: string | null;
}) {
  const withPathways = ministries.filter((m) => pathways.some((p) => p.ministry_id === m.id));
  const [ministry, setMinistry] = useState(withPathways.find((m) => m.id === initialMinistry)?.id ?? (withPathways.length === 1 ? withPathways[0].id : ''));
  const [chosen, setChosen] = useState<string[]>([]);

  const ours = useMemo(() => people.filter((p) => p.ministry_ids.includes(ministry)), [people, ministry]);
  const others = useMemo(() => people.filter((p) => !p.ministry_ids.includes(ministry)), [people, ministry]);
  const paths = pathways.filter((p) => p.ministry_id === ministry);
  // One row per person: a leader is listed once even with two roles in the ministry.
  const team = [...new Map(mentors.filter((m) => m.ministry_id === ministry).map((m) => [m.id, m])).values()].sort((a, b) => a.load - b.load || a.name.localeCompare(b.name));
  const pick = (ministryId: string) => { setMinistry(ministryId); setChosen([]); };
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  if (!withPathways.length) return <p className="small muted">Publish a pathway for a ministry first. Then you can invite people onto it.</p>;
  return (
    <form action={action} style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
      {hiddenFields}
      <div><label htmlFor="imin">Ministry</label>
        <select id="imin" value={ministry} onChange={(e) => pick(e.target.value)} required>
          <option value="" disabled>Choose a ministry</option>
          {withPathways.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>
      {ministry && (
        <>
          <div><label htmlFor="ip">Person</label>
            <select id="ip" name="person" required defaultValue="" key={ministry}>
              <option value="" disabled>Choose</option>
              {ours.length > 0 && <optgroup label={`In ${withPathways.find((m) => m.id === ministry)?.name}`}>{ours.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
              <optgroup label={ours.length ? 'Everyone else' : 'Everyone'}>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            </select>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 'var(--mf-space-2)' }}>
            <legend style={{ fontWeight: 600, marginBottom: 'var(--mf-space-2)' }}>Pathways <span className="small muted" style={{ fontWeight: 400 }}>· choose one or more</span></legend>
            <div className="invite-paths">
              {paths.map((p) => (
                <label key={p.id} className={`invite-path${chosen.includes(p.id) ? ' on' : ''}`}>
                  <input type="checkbox" name="version" value={p.id} checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} /> {p.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div><label htmlFor="im">Mentor</label>
            <select id="im" name="mentor" defaultValue="" key={`m-${ministry}`}>
              <option value="">No mentor yet</option>
              {team.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.load === 0 ? 'no one right now' : `walking with ${m.load}`}</option>)}
            </select>
            {!team.length && <p className="tiny muted" style={{ marginTop: 4 }}>This ministry has no mentors yet. Give someone the mentor role in setup.</p>}
          </div>
          <div><label htmlFor="msg">A personal word (they’ll see it on their invitation)</label>
            <textarea id="msg" name="message" placeholder="I noticed how you welcome people. I’d love to walk with you as you get started." style={{ minHeight: 72 }} /></div>
          <button className="btn pri" type="submit" disabled={!chosen.length} style={{ justifySelf: 'start' }}>
            {chosen.length > 1 ? `Send invitation to ${chosen.length} pathways` : 'Send invitation'}
          </button>
        </>
      )}
    </form>
  );
}
