export const dynamic = 'force-dynamic';
import { devAuthEnabled } from '@/lib/session';
import { supabaseConfigured, supabaseKey, supabaseUrl } from '@/lib/supabase';
import { EmailLinkSignIn } from './email-link';
import { FICTIONAL_PEOPLE } from '@/lib/fictional';
import { passwordSignIn, signInAs } from '../actions';
import { MissionFormBar } from '@/components/shell';

export const metadata = { title: 'Sign in · MissionForm' };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const { err } = await searchParams;
  return (
    <>
      <MissionFormBar note={devAuthEnabled() ? 'Development build · fictional churches only' : undefined} />
      <main style={{ maxWidth: devAuthEnabled() ? 1000 : 480, display: 'grid', gap: 20 }}>
        <div>
          <p className="eyebrow">Sign in</p>
          <h2 className="h">{devAuthEnabled() ? 'Who are you today?' : 'Welcome back'}</h2>
        </div>
        {err && <p className="notice danger" role="alert">{err}</p>}
        {!devAuthEnabled() && supabaseConfigured() && <EmailLinkSignIn url={supabaseUrl()} anonKey={supabaseKey()} />}
        {devAuthEnabled() ? (
          <div className="grid3">
            {FICTIONAL_PEOPLE.map((p) => (
              <form key={p.userId} action={signInAs} className="card pad" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <input type="hidden" name="userId" value={p.userId} />
                <div><strong>{p.name}</strong><p className="muted">{p.role}</p></div>
                {p.needsSecondFactor && (
                  <label className="row muted small" style={{ fontWeight: 500, margin: 0 }}>
                    <input type="checkbox" name="mfa" value="off" /> Sign in without the second factor
                  </label>
                )}
                <button className="btn pri" type="submit">Continue as {p.name.split(' ')[0]}</button>
              </form>
            ))}
          </div>
        ) : supabaseConfigured() ? (
          <form action={passwordSignIn} className="card pad" style={{ display: 'grid', gap: 14 }}>
            <label className="field">Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
            <label className="field">Password<input name="password" type="password" autoComplete="current-password" required /></label>
            <button className="btn pri" type="submit">Sign in</button>
            <p className="muted" style={{ fontSize: 14 }}>Accounts are by invitation from your church. Church admins and staff confirm each sign-in with an authenticator app.</p>
          </form>
        ) : (
          <p className="empty">Sign-in isn’t set up here yet.</p>
        )}
      </main>
    </>
  );
}
