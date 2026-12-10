'use client';
import { useEffect, useRef, useState } from 'react';
import type { PcoImportView } from '@/lib/pco-sync';

// MF-021 review (MF-D-38): every Planning Center import choice, in one dialog, changeable at any time.
// Each row is its own small form posting to a server action; the action returns here on the same tab.
type Action = (form: FormData) => Promise<void>;
type Tab = 'positions' | 'people' | 'schedule' | 'writes' | 'history';
type Props = {
  church: string;
  view: PcoImportView;
  initialTab: Tab | null;
  notice?: { ok?: string; err?: string };
  actions: { setWrite: Action; linkPathway: Action; setShadow: Action; decideItem: Action; mapCampus: Action; mapPosition: Action; setTeam: Action; leaveOutTeam: Action; relinkPerson: Action };
};

export function PcoReview({ church, view, initialTab, notice, actions }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? (view.toResolve.positions || !view.toResolve.people ? 'positions' : 'people'));
  useEffect(() => { if (initialTab) ref.current?.showModal(); }, [initialTab]);
  const open = (t?: Tab) => { if (t) setTab(t); ref.current?.showModal(); };
  const resolve = view.toResolve.positions + view.toResolve.people + view.toResolve.campuses + view.toResolve.writes;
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
          {(['positions', 'people', 'schedule', 'writes', 'history'] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`mf-tab${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
              {t === 'positions' ? 'Teams and positions' : t === 'people' ? 'People' : t === 'schedule' ? 'Upcoming' : t === 'writes' ? 'Writes' : 'Sync history'}
              {t === 'positions' && view.toResolve.positions + view.toResolve.campuses > 0 && <span className="tag t-warn">{view.toResolve.positions + view.toResolve.campuses}</span>}
              {t === 'people' && view.toResolve.people > 0 && <span className="tag t-warn">{view.toResolve.people}</span>}
              {t === 'writes' && view.toResolve.writes > 0 && <span className="tag t-warn">{view.toResolve.writes}</span>}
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

          {tab === 'writes' && <Writes view={view} base={base} hidden={hidden} actions={actions} />}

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

// MF-050: what MissionForm may write to Planning Center, how pathways line up with workflows, where shadows go,
// and anything that stopped for an admin.
const KIND: Record<string, string> = { create_card: 'Create workflow card', promote_card: 'Move workflow card', move_card: 'Move workflow card', schedule_shadow: 'Schedule shadow Sunday', decline_shadow: 'Decline shadow Sunday' };
function Writes({ view, base, hidden, actions }: { view: PcoImportView; base: React.ReactNode; hidden: (n: string, v: string) => React.ReactNode;
  actions: { setWrite: Action; linkPathway: Action; setShadow: Action; decideItem: Action } }) {
  const w = view.writes;
  const Switch = ({ kind, on, title, body }: { kind: string; on: boolean; title: string; body: string }) => (
    <form action={actions.setWrite} className="struct-row">{base}{hidden('kind', kind)}{hidden('on', on ? '0' : '1')}
      <span><b>{title}</b> <span className={`tag ${on ? 't-good' : 't-n'}`}>{on ? 'On' : 'Off'}</span><br /><span className="tiny muted">{body}</span></span>
      <button className={`btn sm${on ? '' : ' pri'}`} type="submit">{on ? 'Switch off' : 'Switch on'}</button>
    </form>
  );
  const teams = view.teams.filter((t) => !t.ignored && t.positions.some((p) => p.serving_role_id));
  return <>
    <p className="small muted m0">MissionForm writes to Planning Center only what you switch on here. It never deletes anything there: a card it made stays, and a shadow Sunday that changes is marked declined.</p>
    <section className="card pad stack" aria-label="What MissionForm may write">
      <h3 className="m0">What MissionForm may write</h3>
      <div className="rows">
        <Switch kind="workflow_cards" on={w.on.workflow_cards} title="Workflow cards"
          body="Accepting an invitation to a linked pathway creates the person’s card; reaching a new stage moves it forward." />
        <Switch kind="shadow_schedule" on={w.on.shadow_schedule} title="Shadow Sundays"
          body="When a mentor confirms a shadow Sunday, the volunteer goes on that Sunday’s plan in the team’s shadow position." />
      </div>
    </section>

    {w.items.length > 0 && <section className="card pad stack" aria-label="Recent writes">
      <h3 className="m0">Recent writes</h3>
      <div className="rows">
        {w.items.map((i) => (
          <div key={i.id} className="struct-row">
            <span><b>{KIND[i.kind] ?? i.kind}</b>{i.person && <span className="tiny muted"> · {i.person.replace(' (fictional)', '')}</span>}{' '}
              <span className={`tag ${i.status === 'done' ? 't-good' : i.status === 'needs_admin' ? 't-warn' : 't-n'}`}>
                {i.status === 'done' ? 'Done' : i.status === 'needs_admin' ? 'Needs you' : i.status === 'dropped' ? 'Dropped' : 'Waiting to go out'}</span>
              {i.detail && <><br /><span className="tiny muted">{i.detail}</span></>}</span>
            {i.status === 'needs_admin' && <span className="row">
              <form action={actions.decideItem}>{base}{hidden('item', i.id)}{hidden('retry', '1')}<button className="btn sm pri" type="submit">Retry</button></form>
              <form action={actions.decideItem}>{base}{hidden('item', i.id)}{hidden('retry', '0')}<button className="btn sm" type="submit">Drop</button></form>
            </span>}
          </div>
        ))}
      </div>
    </section>}

    <section className="card pad stack" aria-label="Pathways and workflows">
      <h3 className="m0">Pathways and workflows</h3>
      {w.workflows.length === 0 && <p className="tiny muted m0">No workflows came through the last sync. Build them in Planning Center People, then Sync now.</p>}
      {w.workflows.length > 0 && groupByMinistry(w.pathways).map(([ministry, list]) => (
        <div key={ministry} className="stack-sm">
          <p className="tiny muted m0"><b>{ministry}</b> · {list.filter((p) => p.workflow).length} of {list.length} linked</p>
          {list.map((p) => <PathwayLink key={p.id} p={p} workflows={w.workflows} base={base} hidden={hidden} action={actions.linkPathway} />)}
        </div>
      ))}
    </section>

    <section className="card pad stack" aria-label="Shadow positions">
      <h3 className="m0">Shadow positions</h3>
      <p className="tiny muted m0">A separate position on each team, so a shadow never fills a real spot. Create it in Planning Center, Sync now, then pick it here.</p>
      <div className="rows">
        {teams.map((t) => (
          <form key={t.external_id} action={actions.setShadow} className="struct-row">{base}{hidden('external_id', t.external_id)}
            <span><b>{t.name}</b>{!t.shadow_position && <span className="tiny muted"> · not set</span>}</span>
            <span className="row">
              <select className="w-auto" name="position" aria-label={`Shadow position on ${t.name}`} defaultValue={t.shadow_position ?? 'none'}>
                <option value="none">None</option>
                {t.positions.map((x) => <option key={x.external_id} value={x.name}>{x.name}</option>)}
              </select>
              <button className="btn sm" type="submit">Save</button>
            </span>
          </form>
        ))}
      </div>
    </section>
  </>;
}

function groupByMinistry(pathways: PcoImportView['writes']['pathways']) {
  const m = new Map<string, PcoImportView['writes']['pathways']>();
  for (const p of pathways) m.set(p.ministry, [...(m.get(p.ministry) ?? []), p]);
  return [...m.entries()];
}

// Each MissionForm stage points at the Planning Center step its card should sit on. A new link matches by name.
function PathwayLink({ p, workflows, base, hidden, action }: { p: PcoImportView['writes']['pathways'][number]; workflows: PcoImportView['writes']['workflows'];
  base: React.ReactNode; hidden: (n: string, v: string) => React.ReactNode; action: Action }) {
  const [wf, setWf] = useState(p.workflow ?? 'none');
  const [open, setOpen] = useState(false);
  const steps = workflows.find((x) => x.external_id === wf)?.steps ?? [];
  const byName = (name: string) => steps.find((st) => st.name.trim().toLowerCase() === name.trim().toLowerCase())?.id ?? '';
  const pick = (key: string, name: string) => (wf === p.workflow ? p.stage_map[key] ?? '' : byName(name));
  const matched = p.stages.filter((st) => pick(st.key, st.name)).length;
  return (
    <form action={action} className="stack-sm struct-direct">{base}{hidden('pathway', p.id)}
      <div className="row">
        <b>{p.name}</b>
        {p.workflow && <span className="tag t-good">Linked</span>}
        <select className="w-auto" name="workflow" aria-label={`Planning Center workflow for ${p.name}`} value={wf} onChange={(e) => setWf(e.target.value)}>
          <option value="none">Not linked</option>
          {workflows.map((x) => <option key={x.external_id} value={x.external_id}>{x.name}</option>)}
        </select>
        <button className="btn sm" type="submit">Save</button>
      </div>
      {wf !== 'none' && p.stages.length > 0 && <>
        <button type="button" className="btn sm quiet w-auto self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
          {matched} of {p.stages.length} stages line up with a step{open ? ' · hide' : ' · change'}</button>
        <div className="stack-sm" hidden={!open}>
          <p className="tiny muted m0">Where the card sits while someone is on each stage. It only ever moves forward.</p>
          {p.stages.map((st) => (
            <label key={`${wf}:${st.key}`} className="row small">
              <span>{st.name} →</span>
              <select className="w-auto" name={`stage_${st.key}`} defaultValue={pick(st.key, st.name)} aria-label={`Planning Center step for ${st.name}`}>
                <option value="">Don’t move the card</option>
                {steps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </label>
          ))}
        </div>
      </>}
    </form>
  );
}
