export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { ChurchShell, MissionFormBar, perspectivesFor } from '@/components/shell';
import { KnowledgeLibrary } from '@/components/library';
import { approvers, library, starterTemplates } from '@/lib/knowledge';
import { TemplatesCard } from '@/components/templates';
import { PathwaysAdminCard } from '@/components/pathways';
import { pathwaysAdmin } from '@/lib/pathways';
import { leaderDashboard, mentorView, volunteerExtras } from '@/lib/mentoring';
import { after } from 'next/server';
import { workPlanningCenterOutbox } from '@/lib/pco-writes';
import { LeaderView, MentorView, NoteReadersCard, UpdateBanner } from '@/components/leading';
import { withUser } from '@/lib/db';
import { myJourneys } from '@/lib/journey';
import { Declined, Invitation, JourneyHome, JourneyPicker } from '@/components/journey';
import { whereIAm } from '@/lib/journey';
import { ApproversCard } from '@/components/approvers';
import { PageHead } from '@/components/ui';

const ROLE_WORDS: Record<string, string> = {
  church_admin: 'Church admin', staff: 'Staff', ministry_leader: 'Ministry leader', mentor: 'Mentor', volunteer: 'Volunteer',
};

const COMING: Record<string, [string, string]> = {
  volunteer: ['Your journey, one step at a time', 'The volunteer journey from the Riverbend prototype arrives with MF-016.'],
  mentor: ['The people you walk with', 'Mentor assignments and conversations arrive with MF-017.'],
  leader: ['Where your people are', 'Readiness conversations and the safeguarding gate arrive with MF-017.'],
  admin: ['Your church', ''],
};

export default async function Home({ searchParams }: { searchParams: Promise<{ church?: string; view?: string; ministry?: string; journey?: string; err?: string; ok?: string }> }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const churches = await myChurches(session);
  if (!churches.length) {
    return (
      <>
        <MissionFormBar signedIn />
        <main><p className="empty">You aren’t part of a church in MissionForm yet. Ask your church admin for an invitation.</p></main>
      </>
    );
  }
  const sp = await searchParams;
  const church = churches.find((c) => c.slug === sp.church) ?? churches[0];
  const { me, ministries, knowledge, needsSecondFactor } = await churchHome(session, church.id);
  const roles = me?.roles ?? [];
  const perspectives = perspectivesFor(roles);
  const view = perspectives.some((p) => p.key === sp.view) ? sp.view! : 'journey';
  const lib = view === 'admin' || view === 'leader' ? await library(session, church.id) : null;
  const appr = view === 'admin' ? await approvers(session, church.id) : null;
  const tpl = view === 'admin' ? await starterTemplates(session, church.id) : null;
  const pw = view === 'admin' ? await pathwaysAdmin(session, church.id) : null;
  const ministry = sp.ministry && /^[0-9a-f-]{36}$/.test(sp.ministry) ? sp.ministry : null;
  const lead = view === 'leader' ? await leaderDashboard(session, church.id, ministry) : null;
  // Leaders and mentors carry queued Planning Center writes out (MF-050), after the page is sent.
  if (view === 'leader' || view === 'mentor') after(() => workPlanningCenterOutbox(session, church.id));
  const mentees = view === 'mentor' ? await mentorView(session, church.id) : null;
  const mine = view === 'volunteer' ? await myJourneys(session, church.id) : null;
  const extras = mine ? await volunteerExtras(session, church.id, mine.journeys.map((j) => j.id)) : null;
  const setupOpen = view === 'admin' ? (await withUser(session, (q) => q<{ n: number }>(`select count(*)::int as n from launch_checklist($1) where not done`, [church.id])))[0].n : null;
  const readers = view === 'admin' ? (await withUser(session, (q) => q<{ r: string[] }>(`select note_readers as r from churches where id = $1`, [church.id])))[0]?.r ?? [] : null;
  const first = me?.display_name.replace(' (fictional)', '').split(' ')[0] ?? 'friend';

  return (
    <ChurchShell church={church} churches={churches} perspectives={perspectives} active={view}
      devNote={devAuthEnabled() ? 'Development build · fictional churches only' : undefined}>
      <div className="page">
        {sp.err && <p className="notice danger" role="alert">{sp.err}</p>}
        {sp.ok && <p className="notice ok" role="status">{sp.ok}</p>}
        {needsSecondFactor && session.aal !== 'aal2' && (
          <p className="notice warn" role="status">
            You’re signed in without your second step, so you can look around but can’t change anything.{' '}
            <Link href="/account/security">Set up two-step sign-in</Link>
          </p>
        )}
        {view === 'journey' ? (
          <>
            <section>
              <PageHead eyebrow={church.branding.displayName ?? church.name} title={`Welcome, ${first}`} />
              <div className="row mt-3">
                {roles.map((r) => <span key={r} className="tag t-teal">{ROLE_WORDS[r] ?? r}</span>)}
                {church.status === 'implementing' && <span className="tag t-warn">Setting up</span>}
              </div>
            </section>
            <div className="grid2">
              <section className="card pad" aria-labelledby="ministries">
                <h3 id="ministries">Ministries</h3>
                {ministries.length ? (
                  <div className="list mt-2">
                    {ministries.map((m) => (
                      <div key={m.id} className="row between">
                        <span><b>{m.name}</b>{m.teams > 0 && <span className="muted small"> · {m.teams} {m.teams === 1 ? 'team' : 'teams'}</span>}</span>
                        {m.safeguarding && <span className="tag t-warn">Safeguarding required</span>}
                      </div>
                    ))}
                  </div>
                ) : <p className="empty mt-3">No ministries yet. Your church admin adds them in setup.</p>}
              </section>
              <section className="card pad" aria-labelledby="knowledge">
                <h3 id="knowledge">How we do things here</h3>
                {knowledge.length ? (
                  <div className="list mt-2">
                    {knowledge.map((k) => (
                      <div key={k.id} className="row between">
                        <Link href={`/knowledge/${k.id}?church=${church.slug}`}><b>{k.title}</b></Link><span className="tag t-n">Revision {k.revision}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="empty mt-3">Nothing approved yet. Approved knowledge shows here once a leader signs off on it.</p>}
              </section>
            </div>
          </>
        ) : (
          <>
            {extras?.updates.map((u) => <UpdateBanner key={u.id} churchSlug={church.slug} u={u} />)}
            {mine ? (
              mine.journeys.length ? (() => {
                // One pathway at a time: the one they picked, else an invitation waiting, else the first unfinished one.
                const order = (j: (typeof mine.journeys)[number]) => { const w = whereIAm(j.steps); return j.answer === null ? 0 : j.answer !== 'accepted' ? 3 : w.done < w.total ? 1 : 2; };
                const list = [...mine.journeys].sort((a, b) => order(a) - order(b));
                const j = list.find((x) => x.id === sp.journey) ?? list[0];
                return (
                  <>
                    <JourneyPicker churchSlug={church.slug} journeys={list} selected={j.id} />
                    {j.answer === null
                      ? <Invitation key={j.id} churchSlug={church.slug} churchName={church.branding.displayName ?? church.name} me={mine.me} j={j} notes={extras?.notes[j.id] ?? []} />
                      : j.answer === 'accepted' ? <JourneyHome key={j.id} churchSlug={church.slug} churchName={church.branding.displayName ?? church.name} me={mine.me} j={j} notes={extras?.notes[j.id] ?? []} />
                      : <Declined key={j.id} churchSlug={church.slug} j={j} />}
                  </>
                );
              })()
              : <section className="journey card pad stack-sm"><h3>Welcome, {mine.me}.</h3><p className="muted">When a ministry leader invites you to serve, your journey starts here: a few short lessons, a mentor, and your first Sunday.</p></section>
            ) : (
              <>
                <PageHead
                  eyebrow={`${view === 'admin' ? 'Administrator' : view === 'leader' ? 'Ministry leader' : 'Mentor'} · ${church.branding.displayName ?? church.name}`}
                  title={COMING[view][0]}
                  lede={view === 'admin' && setupOpen !== null ? (church.status === 'live' ? 'Live. Change your name, colours, structure and people in setup.' : setupOpen ? `${setupOpen} ${setupOpen === 1 ? 'thing' : 'things'} before you launch.` : 'Everything is ready to launch.') : undefined}
                  actions={view === 'admin' ? <Link className="btn pri" href={`/setup?church=${church.slug}`}>{church.status === 'live' ? 'Open setup' : 'Set up and launch'}</Link> : undefined} />
                {!lead && !mentees && view !== 'admin' && <p className="empty">{COMING[view][1]}</p>}
              </>
            )}
            {mentees && <MentorView churchSlug={church.slug} mentees={mentees.mentees} />}
            {lead && <LeaderView churchSlug={church.slug} ministry={ministry} data={lead} />}
            {view === 'admin' ? (
              <>
                <div className="page-2col">
                  <div className="col">{pw && <PathwaysAdminCard churchSlug={church.slug} {...pw} />}</div>
                  <div className="col">{readers && <NoteReadersCard churchSlug={church.slug} readers={readers} />}</div>
                </div>
                {lib && <KnowledgeLibrary churchSlug={church.slug} {...lib} />}
                <div className="page-2col">
                  <div className="col">{appr && <ApproversCard churchSlug={church.slug} {...appr} />}</div>
                  <div className="col">{tpl && <TemplatesCard churchSlug={church.slug} {...tpl} />}</div>
                </div>
              </>
            ) : view === 'leader' && lib ? <KnowledgeLibrary churchSlug={church.slug} {...lib} /> : null}
          </>
        )}
      </div>
    </ChurchShell>
  );
}
