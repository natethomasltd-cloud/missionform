export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { setupData } from '@/lib/setup';
import { ChurchShell, perspectivesFor } from '@/components/shell';
import { PalettePicker } from '@/components/palette';
import { AddMany, KeepPlace } from '@/components/add-many';
import { planningCenterConnection } from '@/lib/planning-center';
import { planningCenterImport } from '@/lib/pco-sync';
import { addPerson, addThing, archiveThing, disconnectPlanningCenter, grantRole, ignorePlanningCenterTeam, linkPlanningCenterTeam, matchPlanningCenterPerson, notNowFromQueue, syncPlanningCenterNow, launch, revokeRole, saveIdentity, updateThing, uploadLogo } from './actions';

// The implementation center (MF-018): everything a church admin needs to set up and launch, without engineering.
const ROLE: Record<string, string> = { church_admin: 'Church admin', staff: 'Staff', ministry_leader: 'Ministry leader', mentor: 'Mentor', volunteer: 'Volunteer' };

export default async function Setup({ searchParams }: { searchParams: Promise<{ church?: string; err?: string; ok?: string; open?: string }> }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const sp = await searchParams;
  const churches = await myChurches(session);
  const church = churches.find((c) => c.slug === sp.church) ?? churches[0];
  if (!church) redirect('/');
  const { me } = await churchHome(session, church.id);
  const perspectives = perspectivesFor(me?.roles ?? []);
  if (!perspectives.some((p) => p.key === 'admin')) redirect(`/?church=${church.slug}`);
  const d = await setupData(session, church.id);
  const pco = await planningCenterConnection(session, church.id);
  const pcoLive = pco && pco.status !== 'revoked';
  const imp = pcoLive ? await planningCenterImport(session, church.id) : null;
  const open = d.checklist.filter((c) => !c.done);
  const hidden = (n: string, v: string) => <input type="hidden" name={n} value={v} />;
  const cs = hidden('church', church.slug);
  const Remove = ({ table, id, label, open, text = 'Remove' }: { table: string; id: string; label: string; open?: string; text?: string }) => (
    <form action={archiveThing}>{cs}{hidden('table', table)}{hidden('id', id)}{open && hidden('open', open)}<button className="btn sm" type="submit" aria-label={`Remove ${label}`}>{text}</button></form>
  );
  const row = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--mf-space-3)', padding: 'var(--mf-space-2) 0', borderTop: '1px solid var(--mf-line)' } as const;

  return (
    <ChurchShell church={church} churches={churches} perspectives={perspectives} active="admin"
      devNote={devAuthEnabled() ? 'Development build · fictional churches only' : undefined}>
      <div style={{ display: 'grid', gap: 'var(--mf-space-5)', maxWidth: 980 }}>
        <Link className="small" href={`/?church=${church.slug}&view=admin`}>← Administrator</Link>
        <header className="stack-sm">
          <p className="eyebrow">Set up {church.branding.displayName ?? church.name}</p>
          <h2 className="h">{d.church.status === 'live' ? 'Your church is live' : open.length ? `${open.length} ${open.length === 1 ? 'thing' : 'things'} before you launch` : 'Ready to launch'}</h2>
        </header>
        {sp.err && <p className="notice danger" role="alert">{sp.err}</p>}
        {sp.ok && <p className="notice ok" role="status">{sp.ok}</p>}

        <section className="card pad stack" aria-labelledby="check">
          <h3 id="check">Launch checklist</h3>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {d.checklist.map((c) => (
              <li key={c.pos} style={{ ...row, justifyContent: 'flex-start', alignItems: 'start' }}>
                <span className={`tag ${c.done ? 't-good' : 't-warn'}`} style={{ minWidth: 72, justifyContent: 'center' }}>{c.done ? 'Done' : 'To do'}</span>
                <span><b>{c.item}</b><br /><span className="small muted">{c.detail}</span></span>
              </li>
            ))}
          </ol>
          {d.church.status === 'implementing' && (
            <form action={launch} className="row">{cs}
              <button className="btn pri" type="submit" disabled={open.length > 0}>Launch {church.branding.displayName ?? church.name}</button>
              {open.length > 0 && <span className="small muted">Launch opens when every item is done. Approvals are recorded by your named approvers in the knowledge library.</span>}
            </form>
          )}
          <p className="small">Templates, pathways and named approvers live on the <Link href={`/?church=${church.slug}&view=admin`}>Administrator</Link> page.</p>
        </section>

        <section id="pco" className="card pad stack" aria-labelledby="pcoh">
          <h3 id="pcoh">Planning Center</h3>
          {pcoLive
            ? <p className="small">Connected to <b>{pco?.external_org_name ?? 'your Planning Center organization'}</b>{pco?.status === 'needs_reauth' ? '. Planning Center needs you to connect again.' : '.'}</p>
            : <p className="small muted">Not connected. Connecting lets MissionForm bring in your people and teams, matched by their Planning Center record, and keep your workflows up to date.</p>}
          <div className="row">
            {pcoLive && pco?.status === 'active' && <form action={syncPlanningCenterNow}>{cs}<button className="btn sm pri" type="submit">Sync now</button></form>}
            <a className={`btn ${pcoLive ? 'sm' : 'pri'}`} href={`/api/auth/pco/connect?church=${church.slug}`}>{pcoLive ? 'Connect again' : 'Connect Planning Center'}</a>
            {pcoLive && <form action={disconnectPlanningCenter}>{cs}<button className="btn sm" type="submit">Disconnect</button></form>}
          </div>
          {imp && <>
            <p className="tiny muted">MissionForm only reads from Planning Center here: people from People, teams and positions from Services. Children aren’t brought in, and nobody is put on a pathway automatically.</p>

            {imp.waiting.length > 0 && <div className="stack">
              <p className="small m0"><b>Teams to link ({imp.waiting.length})</b></p>
              <p className="tiny muted">Link each Planning Center team to a MissionForm team, or create it under a ministry. Leave out any you don’t need.</p>
              <div className="rows">
                {imp.waiting.map((t) => (
                  <div key={t.external_id} className="struct-row">
                    <span><b>{t.name}</b> <span className="tiny muted">{t.positions} position{t.positions === 1 ? '' : 's'} · {t.members} {t.members === 1 ? 'person' : 'people'}</span></span>
                    <form action={linkPlanningCenterTeam} className="row">{cs}{hidden('external_id', t.external_id)}
                      <select className="w-auto" name="team" aria-label={`MissionForm team for ${t.name}`} defaultValue="new">
                        <option value="new">New team…</option>
                        {imp.teams.map((m) => <option key={m.id} value={m.id}>{m.ministry} · {m.name}</option>)}
                      </select>
                      <select className="w-auto" name="ministry" aria-label={`Ministry for a new ${t.name} team`} defaultValue="">
                        <option value="">Ministry (for a new team)</option>
                        {imp.ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                      <input className="w-auto" name="name" aria-label="New team name" defaultValue={t.name} maxLength={80} />
                      <button className="btn sm pri" type="submit">Link</button>
                    </form>
                    <form action={ignorePlanningCenterTeam}>{cs}{hidden('external_id', t.external_id)}<button className="btn sm" type="submit">Leave out</button></form>
                  </div>
                ))}
              </div>
            </div>}

            {imp.held.length > 0 && <div className="stack">
              <p className="small m0"><b>People to match ({imp.held.length})</b></p>
              <p className="tiny muted">Someone in MissionForm already has this name. MissionForm never matches on a name alone, so choose who they are.</p>
              <div className="rows">
                {imp.held.map((h) => (
                  <form key={h.external_id} action={matchPlanningCenterPerson} className="struct-row">{cs}{hidden('external_id', h.external_id)}
                    <b>{h.name}</b>
                    <span className="row">
                      <select className="w-auto" name="person" aria-label={`Who ${h.name} is in MissionForm`} defaultValue="new">
                        <option value="new">Someone new</option>
                        {imp.unlinkedPeople.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
                      </select>
                      <button className="btn sm" type="submit">Match</button>
                    </span>
                  </form>
                ))}
              </div>
            </div>}

            {imp.linked.length > 0 && <div className="stack">
              <p className="small m0"><b>Linked teams</b></p>
              <div className="rows">
                {imp.linked.map((t) => <div key={t.external_id} className="struct-row"><span>{t.name}</span><span className="tiny muted">{t.ministry} · {t.team}</span></div>)}
              </div>
            </div>}

            {imp.runs.length > 0 && <div className="stack">
              <p className="small m0"><b>Sync history</b></p>
              <div className="rows">
                {imp.runs.map((r) => (
                  <div key={r.id} className="struct-row">
                    <span className="small">{new Date(r.started_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <span className="tiny">{r.outcome === 'failed'
                      ? <span className="text-caution">Failed: {(r.reason ?? 'no reason recorded').replace(/\.$/, '')}. Use Sync now to try again.</span>
                      : <span className="muted">{r.counts.people_seen ?? 0} people read · {r.counts.people_added ?? 0} added · {r.counts.servings_opened ?? 0} new on teams{r.outcome === 'partial' ? ' · waiting on you above' : ''}</span>}</span>
                  </div>
                ))}
              </div>
            </div>}
          </>}
        </section>

        {imp && imp.queue.length > 0 && <section id="queue" className="card pad stack" aria-labelledby="qh">
          <h3 id="qh">Pathways queue</h3>
          <p className="small muted">Already serving, with no pathway for their role yet. Invite them from the leader page, or take them off the queue.</p>
          <div className="rows">
            {imp.queue.map((x) => (
              <div key={x.serving_id} className="struct-row">
                <span><b>{x.person_name}</b> <span className="tiny muted">{x.team_name} · {x.role_name}</span></span>
                <form action={notNowFromQueue}>{cs}{hidden('serving', x.serving_id)}<button className="btn sm" type="submit">Not now</button></form>
              </div>
            ))}
          </div>
        </section>}

        <section id="identity" className="card pad stack-lg" aria-labelledby="idh">
          <h3 id="idh">Name, mission and look</h3>
          <form action={uploadLogo} className="row items-end">{cs}
            <div className="church-mark" style={{ width: 64, height: 64 }} aria-hidden="true">{church.logo ? <img src={church.logo} alt="" /> : (church.branding.displayName ?? church.name).slice(0, 1)}</div>
            <div><label htmlFor="logo">Logo <span className="muted fw-500">(full colour, PNG, JPG or WebP, under 512 KB)</span></label>
              <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" required /></div>
            <button className="btn sm" type="submit">Upload</button>
          </form>
          <form action={saveIdentity} className="stack">{cs}
            <div className="row">
              <div style={{ flex: '2 1 240px' }}><label htmlFor="name">Church name</label><input id="name" type="text" name="name" defaultValue={d.church.name.replace(' (fictional)', '')} required /></div>
              <div style={{ flex: '1 1 160px' }}><label htmlFor="dn">Short name <span className="muted fw-500">(optional)</span></label><input id="dn" type="text" name="displayName" defaultValue={d.church.branding.displayName ?? ''} /></div>
            </div>
            <div><label htmlFor="mission">Mission, in one sentence</label><input id="mission" type="text" name="mission" defaultValue={d.church.mission.mission ?? ''} placeholder="Help every person take their next step with Jesus." /></div>
            <PalettePicker logoUrl={church.logo} primary={(d.church.branding.primary ?? '#FF5C28').toUpperCase()} accent={d.church.branding.accent?.toUpperCase() ?? null} />
            <button className="btn pri self-start" type="submit">Save name, mission and colours</button>
          </form>
        </section>

        <KeepPlace>
        <section id="structure" className="card pad stack-lg" aria-labelledby="sth">
          <h3 id="sth">Campuses, ministries, teams and roles</h3>

          <div className="struct-block">
            <p className="eyebrow">Campuses</p>
            {d.campuses.map((c) => (
              <div key={c.id} className="struct-row">
                <form action={updateThing} className="struct-form">{cs}{hidden('table', 'campuses')}{hidden('id', c.id)}
                  <input type="text" name="name" defaultValue={c.name} aria-label={`Campus name: ${c.name}`} required /><button className="btn sm" type="submit">Save</button></form>
                <Remove table="campuses" id={c.id} label={c.name} />
              </div>
            ))}
            <form action={addThing} className="struct-form" data-keep="campus">{cs}{hidden('kind', 'campus')}
              <input type="text" name="name" placeholder="Add a campus, e.g. North Campus" aria-label="New campus" required /><button className="btn sm" type="submit">Add campus</button></form>
          </div>

          <div className="struct-block">
            <p className="eyebrow">Ministries</p>
            {d.ministries.map((m) => {
              const teams = d.teams.filter((t) => t.ministry_id === m.id);
              const roleCount = d.roles.filter((r) => teams.some((t) => t.id === r.team_id)).length;
              const expanded = sp.open === m.id || teams.some((t) => t.id === sp.open);
              return (
                <details key={m.id} id={`m-${m.id}`} className="struct-item" open={expanded}>
                  <summary>
                    <span className="struct-title"><b>{m.name}</b>{m.safeguarding && <span className="tag t-warn">Works with children</span>}</span>
                    <span className="small muted">{teams.length} {teams.length === 1 ? 'team' : 'teams'} · {roleCount} {roleCount === 1 ? 'role' : 'roles'} · <span className="struct-edit">Edit</span></span>
                  </summary>
                  <div className="struct-body">
                    <form action={updateThing} className="struct-form">{cs}{hidden('table', 'ministries')}{hidden('id', m.id)}{hidden('open', m.id)}
                      <input type="text" name="name" defaultValue={m.name} aria-label="Ministry name" required />
                      <label className="struct-check"><input type="checkbox" name="safeguarding" defaultChecked={m.safeguarding} /> Works with children</label>
                      <button className="btn sm" type="submit">Save</button>
                    </form>

                    {teams.map((t) => {
                      const roles = d.roles.filter((r) => r.team_id === t.id);
                      return (
                        <details key={t.id} id={`t-${t.id}`} className="struct-item inner" open={sp.open === t.id}>
                          <summary>
                            <span className="struct-title"><b>{t.name}</b>{t.campus && <span className="small muted">{t.campus}</span>}</span>
                            <span className="small muted">{roles.length ? roles.map((r) => r.name).join(', ') : 'No roles yet'} · <span className="struct-edit">Edit team</span></span>
                          </summary>
                          <div className="struct-body">
                            <form action={updateThing} className="struct-form">{cs}{hidden('table', 'teams')}{hidden('id', t.id)}{hidden('open', t.id)}
                              <input type="text" name="name" defaultValue={t.name} aria-label="Team name" required />
                              {d.campuses.length > 0 && <select name="campus" aria-label="Campus" defaultValue={d.campuses.find((c) => c.name === t.campus)?.id ?? ''}><option value="">Every campus</option>{d.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
                              <button className="btn sm" type="submit">Save</button>
                            </form>
                            <p className="small" style={{ fontWeight: 700, marginTop: 'var(--mf-space-2)' }}>Roles on {t.name}</p>
                            {roles.map((r) => (
                              <div key={r.id} className="struct-row">
                                <form action={updateThing} className="struct-form">{cs}{hidden('table', 'serving_roles')}{hidden('id', r.id)}{hidden('open', t.id)}
                                  <input type="text" name="name" defaultValue={r.name} aria-label={`Role name: ${r.name}`} required /><button className="btn sm" type="submit">Save</button></form>
                                <Remove table="serving_roles" id={r.id} label={r.name} open={t.id} />
                              </div>
                            ))}
                            {!roles.length && <p className="small muted">Add the roles people serve in on this team, like Greeter or Door holder.</p>}
                            <AddMany key={`${t.id}-${roles.length}`} action={addThing} keep={`role-${t.id}`} noun="role" plural="roles"
                              placeholder="Add a role, e.g. Greeter" label={`New role on ${t.name}`}>{cs}{hidden('kind', 'role')}{hidden('parent', t.id)}</AddMany>
                            <div className="struct-row" style={{ borderTop: '1px solid var(--mf-line)', paddingTop: 'var(--mf-space-3)', marginTop: 'var(--mf-space-2)' }}>
                              <span className="tiny muted">Removing the team keeps everyone’s history. Pathways for its roles stop taking new people.</span>
                              <Remove table="teams" id={t.id} label={t.name} open={m.id} text="Remove team" />
                            </div>
                          </div>
                        </details>
                      );
                    })}
                    <AddMany key={`${m.id}-${teams.length}`} action={addThing} keep={`team-${m.id}`} noun="team" plural="teams"
                      placeholder={`Add a team to ${m.name}, e.g. Sunday greeters`} label={`New team in ${m.name}`}>
                      {cs}{hidden('kind', 'team')}{hidden('parent', m.id)}
                      {d.campuses.length > 0 && <select name="campus" aria-label="Campus" defaultValue=""><option value="">Every campus</option>{d.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
                    </AddMany>
                    <div className="struct-row" style={{ borderTop: '1px solid var(--mf-line)', paddingTop: 'var(--mf-space-3)' }}>
                      <span className="tiny muted">Removing the ministry keeps everyone’s history.</span>
                      <Remove table="ministries" id={m.id} label={m.name} text="Remove ministry" />
                    </div>
                  </div>
                </details>
              );
            })}
            <form action={addThing} className="struct-form" data-keep="ministry">{cs}{hidden('kind', 'ministry')}
              <input type="text" name="name" placeholder="Add a ministry, e.g. Next Gen" aria-label="New ministry" required />
              <label className="struct-check"><input type="checkbox" name="safeguarding" /> Works with children</label>
              <button className="btn sm" type="submit">Add ministry</button>
            </form>
          </div>
        </section>
        </KeepPlace>

        <section id="people" className="card pad stack" aria-labelledby="pph">
          <h3 id="pph">People and roles</h3>
          <p className="small muted">Add the people who lead, mentor and serve, and what they do. Sign-in accounts are linked when invitations go out (that needs an email sender).</p>
          <div className="rows">{d.people.map((p) => (
            <div key={p.id} className="row-split">
              <span style={{ flex: '1 1 200px' }}><b>{p.name}</b>{p.email ? <span className="small muted"> · {p.email}</span> : ''}{!p.linked && <span className="tag t-n" style={{ marginLeft: 8 }}>No sign-in yet</span>}</span>
              <span className="row gap-2">
                {p.roles.map((r) => (
                  <form key={r.id} action={revokeRole} className="row" style={{ gap: 4 }}>{cs}{hidden('membership', r.id)}
                    <span className="tag t-teal">{ROLE[r.role]}{r.ministry ? ` · ${r.ministry}` : r.role === 'ministry_leader' || r.role === 'mentor' ? ' · All ministries' : ''}</span>
                    <button className="btn sm" type="submit" aria-label={`Remove ${ROLE[r.role]} from ${p.name}`} style={{ minHeight: 28, padding: '0 8px' }}>×</button>
                  </form>
                ))}
              </span>
            </div>
          ))}</div>
          <div className="grid2 divided">
            <form action={addPerson} className="stack-sm">{cs}
              <label htmlFor="pn" className="m0">Add a person</label>
              <input id="pn" type="text" name="name" placeholder="Full name" required />
              <input type="text" name="email" placeholder="Email (optional)" aria-label="Email" />
              <button className="btn sm self-start" type="submit">Add person</button>
            </form>
            <form action={grantRole} className="stack-sm">{cs}
              <label htmlFor="gp" className="m0">Give someone a role</label>
              <select id="gp" name="person" required defaultValue=""><option value="" disabled>Person</option>{d.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <select name="role" aria-label="Role" defaultValue="volunteer">{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <select name="ministry" aria-label="Ministry" defaultValue=""><option value="">Ministry (for leaders and mentors)</option><option value="all">All ministries (sees every journey)</option>{d.ministries.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              <button className="btn sm self-start" type="submit">Give role</button>
            </form>
          </div>
        </section>
      </div>
    </ChurchShell>
  );
}
