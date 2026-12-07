export const dynamic = 'force-dynamic';
import { devAuthEnabled } from '@/lib/session';
import { FICTIONAL_PEOPLE } from '@/lib/fictional';
import { signInAs } from '../actions';

export default function SignIn() {
  return (
    <>
      <div className="bar"><span className="dot" /><span className="mark">MissionForm</span><span>Development build · fictional churches only</span></div>
      <main className="shell">
        <div>
          <p className="eyebrow">Sign in</p>
          <h1 className="title">Who are you today?</h1>
        </div>
        {devAuthEnabled() ? (
          <div className="grid">
            {FICTIONAL_PEOPLE.map((p) => (
              <form key={p.userId} action={signInAs} className="card" style={{ display: 'grid', gap: 12 }}>
                <input type="hidden" name="userId" value={p.userId} />
                <div><strong>{p.name}</strong><p className="muted">{p.role}</p></div>
                <button className="btn primary" type="submit">Continue as {p.name.split(' ')[0]}</button>
              </form>
            ))}
          </div>
        ) : (
          <p className="empty">Sign-in isn’t set up in this environment yet. Invitation-only accounts arrive with MF-004.</p>
        )}
      </main>
    </>
  );
}
