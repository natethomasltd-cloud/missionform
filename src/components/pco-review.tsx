'use client';
import { useEffect, useRef, useState } from 'react';
import type { PcoImportView } from '@/lib/pco-sync';

// MF-021 review (MF-D-38): every Planning Center import choice, in one dialog, changeable at any time.
// Each row is its own small form posting to a server action; the action returns here on the same tab.
type Action = (form: FormData) => Promise<void>;
type Tab = 'positions' | 'people' | 'schedule' | 'history';
type Props = {
  church: string;
  view: PcoImportView;
  initialTab: Tab | null;
  notice?: { ok?: string; err?: string };
  actions: { mapCampus: Action; mapPosition: Action; setTeam: Action; leaveOutTeam: Action; relinkPerson: Action };
};

export function PcoReview({ church, view, initialTab, notice, actions }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? (view.toResolve.positions || !view.toResolve.people ? 'positions' : 'people'));
  useEffect(() => { if (initialTab) ref.current?.showModal(); }, [initialTab]);
  const open = (t?: Tab) => { if (t) setTab(t); ref.current?.showModal(); };
  const resolve = view.toResolve.positions + view.toResolve.people + view.toResolve.campuses;
  const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;
  const base = <>{hidden('church', church)}{hidden('review', tab)}</>;
  const byGroup = groupRoles(view.roles);

  return (
    <>
      <button type="button" className={`btn sm ${resolve ? 'pri' : ''}`} onClick={() => open()} aria-haspopup="dialog">
        Review import{resolve ? ` · ${resolve} to resolve` : ''}
      </button>

      <dialog ref={ref} className="mf-dialog" aria-labelledby="pco-review-title">
        <div className="mf-dialog-head">
          <h2 id="pco-review-title" className="m0">Planning Center import</h2>
          <form method="dialog"><button className="btn sm" aria-label="Close">Close</button></form>
        </div>
        <div className="tabs mf-dialog-tabs" role="tablist" aria-label="What to review">
          {(['positions', 'people', 'schedule', 'history'] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`mf-tab${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
              {t === 'positions' ? 'Teams and positions' : t === 'people' ? 'People' : t === 'schedule' ? 'Upcoming' : 'Sync history'}
              {t === 'positions' && view.toResolve.positions + view.toResolve.campuses > 0 && <span className="tag t-warn">{view.toResolve.positions + view.toResolve.campuses}</span>}
              {t === 'people' && view.toResolve.people > 0 && <span className="tag t-warn">{view.toResolve.people}</span>}
            </button>
          ))}
        </div>

        <div className="mf-dialog-body stack" role="tabpanel">
          {initialTab && notice?.err && <p className="notice danger m0" role="alert">{notice.err}</p>}
          {initialTab && notice?.ok && <p className="notice ok m0" role="status">{notice.ok}</p>}
          {tab === 'positions' && <>
            <p className="small muted m0">Point each Planning Center position at the MissionForm role its people serve in. A team’s default fills any position you haven’t mapped. Change any of it later.</p>
            {view.campuses.length > 0 && <section className="card pad stack" aria-label="Planning Center campuses">
              <h3 className="m0">Campuses</h3>
              <div className="rows">
                {view.campuses.map((c) => (
                  <form key={c.external_id} action={actions.mapCampus} className="struct-row">{base}{hidden('external_id', c.external_id)}
                    <span><b>{c.name}</b>{' '}{!c.campus_id && !c.left_out && <span className="tag t-warn">Needs a campus</span>}{c.left_out && <span className="tag t-n">Left out</span>}</span>
                    <span className="row">
                      <select className="w-auto" name="campus" aria-label={`MissionForm campus for ${c.name}`} defaultValue={c.left_out ? 'leave_out' : c.campus_id ?? ''}>
                        <option value="" disabled>Choose a campus…</option>
                        {view.localCampuses.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                        <option value="leave_out">Leave out</option>
                      </select>
                      <button className="btn sm" type="submit">Save</button>
                    </span>
                  </form>
                ))}
              </div>
            </section>}
            {view.teams.length === 0 && <p className="empty">Nothing yet. Sync with Planning Center first.</p>}
            {view.teams.map((t) => (
              <section key={t.external_id} className={`card pad stack${t.ignored ? ' muted' : ''}`} aria-label={`Planning Center team ${t.name}`}>
                <div className="struct-row">
                  <h3 className="m0">{t.name} {t.ignored && <span className="tag t-n">Left out</span>}</h3>
                  <form action={actions.leaveOutTeam}>{base}{hidden('external_id', t.external_id)}{hidden('out', t.ignored ? '0' : '1')}
                    <button className="btn sm" type="submit">{t.ignored ? 'Bring back' : 'Leave team out'}</button>
                  </form>
                </div>
                {!t.ignored && <>
                  <DefaultTeam team={t} view={view} base={base} hidden={hidden} action={actions.setTeam} />
                  <div className="rows">
                    {t.positions.map((p) => (
                      <form key={p.external_id} action={actions.mapPosition} className="struct-row">{base}{hidden('external_id', p.external_id)}
                        <span>
                          <b>{p.name}</b> <span className="tiny muted">{p.people} {p.people === 1 ? 'person' : 'people'}</span>{' '}
                          {!p.serving_role_id && !p.left_out && <span className="tag t-warn">Needs a role</span>}
                          {p.left_out && <span className="tag t-n">Left out</span>}
                        </span>
                        <span className="row">
                          <select className="w-auto" name="role" aria-label={`MissionForm role for ${t.name} · ${p.name}`}
                            defaultValue={p.left_out ? 'leave_out' : p.serving_role_id ?? ''}>
                            <option value="" disabled>Choose a role…</option>
                            {byGroup.map(([g, roles]) => (
                              <optgroup key={g} label={g}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
                            ))}
                            <option value="leave_out">Leave out</option>
                          </select>
                          <button className="btn sm" type="submit">Save</button>
                        </span>
                      </form>
                    ))}
                  </div>
                </>}
              </section>
            ))}
          </>}

          {tab === 'people' && <>
            <p className="small muted m0">Who each Planning Center person is here. MissionForm never matches on a name alone. Pointing someone at an existing person merges away a duplicate the import made, if it has no sign-in, roles or journeys.</p>
            <div className="rows">
              {view.people.map((p) => (
                <form key={p.external_id} action={actions.relinkPerson} className="struct-row">{base}{hidden('external_id', p.external_id)}
                  <span>
                    <b>{p.name}</b>{' '}
                    {p.held_reason === 'same_name' && <span className="tag t-warn">Same name as someone here</span>}
                    {p.held_reason === 'left_out' && <span className="tag t-n">Left out</span>}
                    {p.status === 'inactive' && <span className="tag t-n">Inactive in Planning Center</span>}
                    {p.person_name && p.person_name !== p.name && <span className="tiny muted"> is {p.person_name} here</span>}
                  </span>
                  <span className="row">
                    <select className="w-auto" name="person" aria-label={`Who ${p.name} is in MissionForm`} defaultValue={p.person_id ?? (p.held_reason === 'left_out' ? 'leave_out' : '')}>
                      <option value="" disabled>Choose…</option>
                      {p.person_id && <option value={p.person_id}>{p.person_name} (linked now)</option>}
                      {view.unlinkedPeople.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
                      <option value="new">Someone new</option>
                      <option value="leave_out">Leave out</option>
                    </select>
                    <button className="btn sm" type="submit">Save</button>
                  </span>
                </form>
              ))}
            </div>
          </>}

          {tab === 'schedule' && <>
            <p className="small muted m0">Who Planning Center has scheduled in the next 8 weeks, in MissionForm’s terms. Readiness comes next: whether each person is ready for the role they’re scheduled in.</p>
            {view.upcoming.length === 0 && <p className="empty">Nobody is scheduled in the next 8 weeks, or there hasn’t been a sync since schedules were added. Sync now to check.</p>}
            <div className="rows">
              {view.upcoming.map((u, i) => (
                <div key={i} className="struct-row">
                  <span>
                    <span className="small"><LocalTime iso={u.starts_at} date /></span>{' '}
                    <b>{u.person_name}</b> <span className="tiny muted">{u.role_name ?? u.position_name}</span>{' '}
                    {!u.serving_role_id && <span className="tag t-warn">Position not mapped</span>}
                    {!u.person_id && <span className="tag t-warn">Not linked</span>}
                  </span>
                  <span className={`tag ${u.status === 'confirmed' ? 't-good' : u.status === 'declined' ? 't-bad' : 't-warn'}`}>
                    {u.status === 'confirmed' ? 'Confirmed' : u.status === 'declined' ? 'Declined' : 'Not answered'}
                  </span>
                </div>
              ))}
            </div>
          </>}

          {tab === 'history' && <div className="rows">
            {view.runs.length === 0 && <p className="empty">No syncs yet.</p>}
            {view.runs.map((r) => (
              <div key={r.id} className="struct-row">
                <span className="small"><LocalTime iso={r.started_at} /></span>
                <span className="tiny">{r.outcome === 'failed'
                  ? <span className="text-caution">Failed: {(r.reason ?? 'no reason recorded').replace(/\.$/, '')}.</span>
                  : <span className="muted">{r.counts.people_seen ?? 0} people read · {r.counts.people_added ?? 0} added · {r.counts.servings_opened ?? 0} new on teams · {r.counts.servings_ended ?? 0} ended{r.counts.scheduled != null ? ` · ${r.counts.scheduled} scheduled` : ''}</span>}</span>
              </div>
            ))}
          </div>}
        </div>
      </dialog>
    </>
  );
}

function DefaultTeam({ team, view, base, hidden, action }: {
  team: PcoImportView['teams'][number]; view: PcoImportView; base: React.ReactNode;
  hidden: (n: string, v: string) => React.ReactNode; action: Action;
}) {
  const [choice, setChoice] = useState(team.team_id ?? 'none');
  return (
    <form action={action} className="row">{base}{hidden('external_id', team.external_id)}
      <label className="small" htmlFor={`def-${team.external_id}`}>Default team</label>
      <select id={`def-${team.external_id}`} className="w-auto" name="team" value={choice} onChange={(e) => setChoice(e.target.value)}>
        <option value="none">None</option>
        {view.localTeams.map((m) => <option key={m.id} value={m.id}>{m.direct ? `${m.ministry} (its own roles)` : `${m.ministry} · ${m.name}`}</option>)}
        <option value="new">New team…</option>
      </select>
      {choice === 'new' && <>
        <select className="w-auto" name="ministry" aria-label={`Ministry for the new ${team.name} team`} defaultValue="">
          <option value="" disabled>Ministry…</option>
          {view.ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <input className="w-auto" name="name" aria-label="New team name" defaultValue={team.name} maxLength={80} />
      </>}
      <button className="btn sm" type="submit">Save</button>
    </form>
  );
}

// The viewer's own time zone, not the server's.
export function LocalTime({ iso, date }: { iso: string; date?: boolean }) {
  const [text, setText] = useState(() => new Date(iso).toISOString().slice(0, date ? 10 : 16).replace('T', ' ') + (date ? '' : ' UTC'));
  useEffect(() => { setText(new Date(iso).toLocaleString(undefined, date ? { weekday: 'short', month: 'short', day: 'numeric' } : { dateStyle: 'medium', timeStyle: 'short' })); }, [iso, date]);
  return <time dateTime={iso}>{text}</time>;
}

function groupRoles(roles: PcoImportView['roles']): [string, PcoImportView['roles']][] {
  const m = new Map<string, PcoImportView['roles']>();
  for (const r of roles) { const g = r.direct ? r.ministry : `${r.ministry} · ${r.team}`; m.set(g, [...(m.get(g) ?? []), r]); }
  return [...m.entries()];
}
