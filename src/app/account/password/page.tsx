export const dynamic = 'force-dynamic';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { setPassword } from '../../actions';

export const metadata = { title: 'Set your password · MissionForm' };

// Reached from an invitation or recovery email (auth/confirm), already signed in by that link.
export default async function Password({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const { err } = await searchParams;
  if (!(await getSession())) redirect('/sign-in');
  return (
    <main className="shell-narrow" style={{ maxWidth: 440 }}>
      <div><p className="eyebrow">Your account</p><h2 className="h">Set your password</h2></div>
      {err && <p className="notice danger" role="alert">{err}</p>}
      <form action={setPassword} className="card pad" style={{ display: 'grid', gap: 14 }}>
        <label className="field">New password<input name="password" type="password" autoComplete="new-password" minLength={12} required autoFocus /></label>
        <label className="field">Type it again<input name="confirm" type="password" autoComplete="new-password" minLength={12} required /></label>
        <p className="muted" style={{ fontSize: 14 }}>At least 12 characters. A short sentence works well.</p>
        <button className="btn pri" type="submit">Save and continue</button>
      </form>
    </main>
  );
}
