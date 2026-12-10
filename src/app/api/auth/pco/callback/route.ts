import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { getSession, unseal } from '@/lib/session';
import { completeConnection, PCO_STATE_COOKIE, PCO_STATE_MAX_AGE, type PcoState } from '@/lib/planning-center';

export const dynamic = 'force-dynamic';

// Planning Center sends the admin back here with ?code and ?state (or ?error if they declined).
// Registered redirect URIs: {origin}/api/auth/pco/callback for the hosted app and for http://localhost:3000.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const params = request.nextUrl.searchParams;
  const s = unseal<PcoState>(request.cookies.get(PCO_STATE_COOKIE)?.value);
  const to = (q: Record<string, string>) => {
    const res = NextResponse.redirect(`${origin}/setup?${new URLSearchParams({ ...(s ? { church: s.slug } : {}), tab: 'connections', ...q })}`);
    res.cookies.set(PCO_STATE_COOKIE, '', { path: '/api/auth/pco', maxAge: 0 });
    return res;
  };

  const session = await getSession();
  if (!session) return NextResponse.redirect(`${origin}/sign-in`);
  const given = params.get('state') ?? '';
  const sameState = !!s && given.length === s.state.length && timingSafeEqual(Buffer.from(given), Buffer.from(s.state));
  if (!s || !sameState || s.userId !== session.userId || Date.now() - s.iat > PCO_STATE_MAX_AGE * 1000) {
    return to({ err: 'That Planning Center sign-in expired or didn’t start here. Connect again from setup.' });
  }
  if (params.get('error')) return to({ err: 'Planning Center wasn’t connected: the sign-in was cancelled or declined.' });
  const code = params.get('code');
  if (!code) return to({ err: 'Planning Center didn’t send a sign-in code. Connect again from setup.' });

  try {
    const { orgName } = await completeConnection(session, origin, code, s);
    return to({ ok: `Connected to ${orgName} in Planning Center.` });
  } catch (e) {
    return to({ err: (e as Error).message });
  }
}
