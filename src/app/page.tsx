export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession, devAuthEnabled } from '@/lib/session';
import { churchHome, myChurches } from '@/lib/church';
import { ChurchShell, MissionFormBar, type Perspective } from '@/components/shell';

const ROLE_WORDS: Record<string, string> = {
  church_admin: 'Church admin', staff: 'Staff', ministry_leader: 'Ministry leader', mentor: 'Mentor', volunteer: 'Volunteer',
};

// The prototype's perspectives, shown only to people who hold that role here.
function perspectivesFor(roles: string[]): Perspective[] {
  const has = (...r: string[]) => r.some((x) => roles.includes(x));
  return [
    { key: 'journey', label: 'The journey' },
    { key: 'volunteer', label: 'Volunteer' },
    ...(has('mentor', 'ministry_leader', 'staff', 'church_admin') ? [{ key: 'mentor', label: 'Mentor' }] : []),
    ...(has('ministry_leader', 'staff', 'church_admin') ? [{ key: 'leader', label: 'Ministry leader' }] : []),
    ...(has('church_admin') ? [{ key: 'admin', label: 'Administrator' }] : []),
  ];
}

const COMING: Record<string, [string, string]> = {
  volunteer: ['Your journey, one step at a time', 'The volunteer journey from the Riverbend prototype arrives with MF-016.'],
  mentor: ['The people you walk with', 'Mentor assignments and conversations arrive with MF-017.'],
  leader: ['Where your people are', 'Readiness conversations and the safeguarding gate arrive with MF-017.'],
  admin: ['Set up your church', 'The implementation center arrives with MF-018.'],
};

export default async function Home({ searchParams }: { searchParams: Promise<{ church?: string; view?: string }> }) {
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
  const first = me?.display_name.replace(' (fictional)', '').split(' ')[0] ?? 'friend';

  return (
    <ChurchShell church={church} churches={churches} perspectives={perspectives} active={view}
      devNote={devAuthEnabled() ? 'Development build · fictional churches only' : undefined}>
      <div style={{ display: 'grid', gap: 20 }}>
        {needsSecondFactor && session.aal !== 'aal2' && (
          <p className="notice warn" role="status">
            You’re signed in without your second step, so you can look around but can’t change anything.{' '}
            <Link href="/account/security">Set up two-step sign-in</Link>
          </p>
        )}
        {view === 'journey' ? (
          <>
            <section>
              <p className="eyebrow">{church.branding.displayName ?? church.name}</p>
              <h2 className="h">Welcome, {first}</h2>
              <div className="row" style={{ marginTop: 12 }}>
                {roles.map((r) => <span key={r} className="tag t-teal">{ROLE_WORDS[r] ?? r}</span>)}
                {church.status === 'implementing' && <span className="tag t-warn">Setting up</span>}
              </div>
            </section>
            <div className="grid2">
              <section className="card pad" aria-labelledby="ministries">
                <h3 id="ministries">Ministries</h3>
                {ministries.length ? (
                  <div className="list" style={{ marginTop: 8 }}>
                    {ministries.map((m) => (
                      <div key={m.id} className="row" style={{ justifyContent: 'space-between' }}>
                        <span><b>{m.name}</b> <span className="muted small">· {m.teams} {m.teams === 1 ? 'team' : 'teams'}</span></span>
                        {m.safeguarding && <span className="tag t-warn">Safeguarding required</span>}
                      </div>
                    ))}
                  </div>
                ) : <p className="empty" style={{ marginTop: 12 }}>No ministries yet. Your church admin adds them in setup.</p>}
              </section>
              <section className="card pad" aria-labelledby="knowledge">
                <h3 id="knowledge">How we do things here</h3>
                {knowledge.length ? (
                  <div className="list" style={{ marginTop: 8 }}>
                    {knowledge.map((k) => (
                      <div key={k.title} className="row" style={{ justifyContent: 'space-between' }}>
                        <b>{k.title}</b><span className="tag t-n">Revision {k.revision}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="empty" style={{ marginTop: 12 }}>Nothing approved yet. Approved knowledge shows here once a leader signs off on it.</p>}
              </section>
            </div>
          </>
        ) : (
          <section className="card pad">
            <h2 className="h">{COMING[view][0]}</h2>
            <p className="empty" style={{ marginTop: 16 }}>{COMING[view][1]}</p>
          </section>
        )}
      </div>
    </ChurchShell>
  );
}
