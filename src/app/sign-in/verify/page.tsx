export const dynamic = 'force-dynamic';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { signOut, verifyTotp } from '../../actions';

export const metadata = { title: 'Confirm it’s you · MissionForm' };

export default async function Verify({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const { err } = await searchParams;
  if (!(await getSession())) redirect('/sign-in');
  return (
    <main className="shell-narrow" style={{ maxWidth: 420 }}>
      <div>
        <p className="eyebrow">Second step</p>
        <h2 className="h">Confirm it’s you</h2>
        <p className="muted">Enter the 6-digit code from your authenticator app.</p>
      </div>
      {err && <p className="notice danger" role="alert">{err}</p>}
      <form action={verifyTotp} className="card pad" style={{ display: 'grid', gap: 14 }}>
        <input className="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus aria-label="Authentication code" />
        <button className="btn pri" type="submit">Verify</button>
      </form>
      <form action={signOut}><button className="btn" type="submit">Use a different account</button></form>
    </main>
  );
}
