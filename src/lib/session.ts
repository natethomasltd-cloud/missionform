import 'server-only';
import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { redirect } from 'next/navigation';
import { supabaseConfigured, supabaseServer } from './supabase';

export type Session = { userId: string; aal: 'aal1' | 'aal2' };

const COOKIE = 'mf_session';

// Development sign-in as a fictional person works only outside production and only when explicitly enabled.
// Everywhere else, Supabase Auth: invitation-only accounts, a second factor for church admins and staff.
export const devAuthEnabled = () => process.env.NODE_ENV !== 'production' && process.env.MF_DEV_AUTH === '1';

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set to at least 32 characters');
  return s;
}
const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');

// A short-lived value the browser carries but can't forge or read meaning into (used for the Planning Center
// OAuth state). Signed with the session secret; callers check its age.
export function seal(value: unknown): string {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
export function unseal<T>(raw: string | undefined): T | null {
  const [payload, sig] = (raw ?? '').split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()) as T; } catch { return null; }
}

export async function writeDevSession(session: Session) {
  if (!devAuthEnabled()) throw new Error('Development sign-in is disabled');
  const payload = Buffer.from(JSON.stringify({ ...session, iat: Date.now() })).toString('base64url');
  (await cookies()).set(COOKIE, `${payload}.${sign(payload)}`, { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 60 * 60 * 12 });
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
  if (supabaseConfigured()) await (await supabaseServer()).auth.signOut();
}

export async function getSession(): Promise<Session | null> {
  if (!devAuthEnabled()) {
    if (!supabaseConfigured()) return null;
    // getClaims verifies the access token's signature before trusting it.
    const { data, error } = await (await supabaseServer()).auth.getClaims();
    if (error || !data?.claims?.sub) return null;
    return { userId: data.claims.sub, aal: data.claims.aal === 'aal2' ? 'aal2' : 'aal1' };
  }
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (Date.now() - data.iat > 12 * 60 * 60 * 1000) return null;
  return { userId: data.userId, aal: data.aal === 'aal2' ? 'aal2' : 'aal1' };
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect('/sign-in');
  return s;
}
