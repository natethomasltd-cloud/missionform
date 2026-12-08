export const dynamic = 'force-dynamic';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { supabaseConfigured, supabaseKey, supabaseUrl } from '@/lib/supabase';
import { EnrollTotp } from './enroll';

export const metadata = { title: 'Set up two-step sign-in · MissionForm' };

export default async function Security() {
  if (!supabaseConfigured()) redirect('/sign-in');
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (session.aal === 'aal2') redirect('/');
  return (
    <main className="shell-narrow" style={{ maxWidth: 480 }}>
      <div>
        <p className="eyebrow">Your account</p>
        <h2 className="h">Set up two-step sign-in</h2>
        <p className="muted">Church admins and staff confirm each sign-in with a code from an authenticator app, such as 1Password, Google Authenticator or Microsoft Authenticator. It takes about a minute. Until then you can look around, but you can’t change anything.</p>
      </div>
      <EnrollTotp url={supabaseUrl()} anonKey={supabaseKey()} />
    </main>
  );
}
