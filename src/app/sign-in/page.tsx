export const dynamic = 'force-dynamic';
import { devAuthEnabled } from '@/lib/session';
import { supabaseConfigured } from '@/lib/supabase';
import { FICTIONAL_PEOPLE } from '@/lib/fictional';
import { passwordSignIn, signInAs } from '../actions';

export const metadata = { title: 'Sign in · MissionForm' };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const { err } = await searchParams;
  return (
    <>
      <div className="bar"><span className="dot" /><span className="mark">MissionForm</span>{devAuthEnabled() && <span>Development build · fictional churches only</span>}</div>
      <main className="shell" style={{ maxWidth: devAuthEnabled() ? 960 : 440 }}>
        <div>
          <p className="eyebrow">Sign in</p>
          <h1 className="title">{devAuthEnabled() ? 'Who are you today?' : 'Welcome back'}</h1>
        </div>
        {err && <p className="notice danger" role="alert">{err}</p>}
        {devAuthEnabled() ? (
          <div className="grid">
            {FICTIONAL_PEOPLE.map((p) => (
              <form key={p.userId} action={signInAs} className="card" style={{ display: 'grid', gap: 12 }}>
                <input type="hidden" name="userId" value={p.userId} />
                <div><strong>{p.name}</strong><p className="muted">{p.role}</p></div>
                {p.needsSecondFactor && (
                  <label className="row muted" style={{ fontSize: 14 }}>
                    <input type="checkbox" name="mfa" value="off" /> Sign in without the second factor
                  </label>
                )}
                <button className="btn primary" type="submit">Continue as {p.name.split(' ')[0]}</button>
              </form>
            ))}
          </div>
        ) : supabaseConfigured() ? (
          <form action={passwordSignIn} className="card" style={{ display: 'grid', gap: 14 }}>
            <label className="field">Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
            <label className="field">Password<input name="password" type="password" autoComplete="current-password" required /></label>
            <button className="btn primary" type="submit">Sign in</button>
            <p className="muted" style={{ fontSize: 14 }}>Accounts are by invitation from your church. Church admins and staff confirm each sign-in with an authenticator app.</p>
          </form>
        ) : (
          <p className="empty">Sign-in isn’t set up here yet.</p>
        )}
      </main>
    </>
  );
}
