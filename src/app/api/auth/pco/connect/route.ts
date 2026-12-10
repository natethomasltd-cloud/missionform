import { NextResponse, type NextRequest } from 'next/server';
import { getSession, seal } from '@/lib/session';
import { myChurches } from '@/lib/church';
import { authorizeUrl, isChurchAdmin, newState, PCO_STATE_COOKIE, PCO_STATE_MAX_AGE } from '@/lib/planning-center';

export const dynamic = 'force-dynamic';

// Starts connecting a church to Planning Center: a church admin (second factor included) is sent to Planning
// Center to sign in and approve. The state and PKCE verifier travel in a signed, short-lived cookie that only
// the callback reads.
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const session = await getSession();
  if (!session) return NextResponse.redirect(`${origin}/sign-in`);
  const slug = request.nextUrl.searchParams.get('church');
  const churches = await myChurches(session);
  const church = churches.find((c) => c.slug === slug) ?? (slug ? undefined : churches[0]);
  const back = (msg: string) => NextResponse.redirect(`${origin}/setup?${new URLSearchParams({ ...(church ? { church: church.slug } : {}), tab: 'connections', err: msg })}`);
  if (!church) return NextResponse.redirect(`${origin}/`);
  if (!(await isChurchAdmin(session, church.id))) return back('Only a church admin, signed in with a second factor, can connect Planning Center.');

  const s = newState(church.id, church.slug, session.userId);
  let url: string;
  try { url = authorizeUrl(origin, s); } catch (e) { return back((e as Error).message); }
  const res = NextResponse.redirect(url);
  res.cookies.set(PCO_STATE_COOKIE, seal(s), {
    httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https://'), path: '/api/auth/pco', maxAge: PCO_STATE_MAX_AGE,
  });
  return res;
}
