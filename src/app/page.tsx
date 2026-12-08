export const dynamic = 'force-dynamic';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { CSSProperties } from 'react';
import { getSession } from '@/lib/session';
import { churchHome, myChurches, type Church } from '@/lib/church';
import { signOut } from './actions';

const ROLE_WORDS: Record<string, string> = {
  church_admin: 'Church admin', staff: 'Staff', ministry_leader: 'Ministry leader', mentor: 'Mentor', volunteer: 'Volunteer',
};

function churchStyle(c: Church): CSSProperties {
  const { primary, primaryDark, accent } = c.branding;
  return {
    ...(primary ? { '--church': `light-dark(${primary}, ${primaryDark ?? primary})` } : {}),
    ...(accent ? { '--church-accent': accent } : {}),
  } as CSSProperties;
}

export default async function Home({ searchParams }: { searchParams: Promise<{ church?: string }> }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const churches = await myChurches(session);
  if (!churches.length) {
    return <main className="shell"><p className="empty">You aren’t part of a church in MissionForm yet. Ask your church admin for an invitation.</p></main>;
  }
  const { church: slug } = await searchParams;
  const church = churches.find((c) => c.slug === slug) ?? churches[0];
  const { me, ministries, knowledge, needsSecondFactor } = await churchHome(session, church.id);

  return (
    <div style={churchStyle(church)}>
      <div className="bar">
        <span className="dot" /><span className="mark">MissionForm</span>
        <span style={{ flex: 1 }}>Development build · fictional churches only</span>
        <form action={signOut}><button className="btn" style={{ minHeight: 32, padding: '4px 10px', background: 'transparent', color: '#F5F4F0' }}>Sign out</button></form>
      </div>
      <main className="shell">
        {churches.length > 1 && (
          <nav className="row" aria-label="Your churches">
            {churches.map((c) => (
              <Link key={c.id} href={`/?church=${c.slug}`} className="btn" aria-current={c.id === church.id ? 'page' : undefined}
                style={c.id === church.id ? { borderColor: 'var(--church)' } : undefined}>
                {c.branding.displayName ?? c.name}
              </Link>
            ))}
          </nav>
        )}
        {needsSecondFactor && session.aal !== 'aal2' && (
          <p className="notice warn" role="status">
            You’re signed in without your second step, so you can look around but can’t change anything.{' '}
            <Link href="/account/security">Set up two-step sign-in</Link>
          </p>
        )}
        <header className="card" style={{ borderTop: '6px solid var(--church)' }}>
          <p className="eyebrow">{church.branding.displayName ?? church.name}</p>
          <h1 className="title">Welcome, {me?.display_name.replace(' (fictional)', '').split(' ')[0] ?? 'friend'}</h1>
          <div className="row" style={{ marginTop: 12 }}>
            {(me?.roles ?? []).map((r) => <span key={r} className="pill">{ROLE_WORDS[r] ?? r}</span>)}
            {church.status === 'implementing' && <span className="pill warn">Setting up</span>}
          </div>
        </header>

        <section className="card" aria-labelledby="ministries">
          <h2 id="ministries" style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>Ministries</h2>
          {ministries.length ? (
            <div className="grid">
              {ministries.map((m) => (
                <div key={m.id} className="card" style={{ padding: 16 }}>
                  <strong>{m.name}</strong>
                  <p className="muted">{m.teams} {m.teams === 1 ? 'team' : 'teams'}</p>
                  {m.safeguarding && <span className="pill warn" style={{ marginTop: 8 }}>Safeguarding required</span>}
                </div>
              ))}
            </div>
          ) : <p className="empty">No ministries yet. Your church admin adds them in setup.</p>}
        </section>

        <section className="card" aria-labelledby="knowledge">
          <h2 id="knowledge" style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>How we do things here</h2>
          {knowledge.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
              {knowledge.map((k) => <li key={k.title}>{k.title} <span className="muted">· revision {k.revision}</span></li>)}
            </ul>
          ) : <p className="empty">Nothing approved yet. Approved knowledge shows here once a leader signs off on it.</p>}
        </section>
      </main>
    </div>
  );
}
