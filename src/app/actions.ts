'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { clearSession, devAuthEnabled, writeDevSession } from '@/lib/session';
import { supabaseConfigured, supabaseServer } from '@/lib/supabase';
import { withUser } from '@/lib/db';
import { FICTIONAL_PEOPLE } from '@/lib/fictional';

const fail = (path: string, msg: string): never => redirect(`${path}?err=${encodeURIComponent(msg)}`);

export async function signInAs(form: FormData) {
  if (!devAuthEnabled()) redirect('/sign-in');
  const id = z.string().uuid().parse(form.get('userId'));
  if (!FICTIONAL_PEOPLE.some((p) => p.userId === id)) redirect('/sign-in');
  await writeDevSession({ userId: id, aal: form.get('mfa') === 'off' ? 'aal1' : 'aal2' });
  redirect('/');
}

// After any sign-in: confirm the second factor if they have one; send admins and staff without one to set it up.
async function routeAfterSignIn(userId: string): Promise<never> {
  const supabase = await supabaseServer();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') redirect('/sign-in/verify');
  const current = (aal?.currentLevel === 'aal2' ? 'aal2' : 'aal1') as 'aal1' | 'aal2';
  const needs = await withUser({ userId, aal: current }, async (q) => (await q<{ n: boolean }>('select needs_second_factor() as n'))[0]?.n);
  if (needs && current !== 'aal2') redirect('/account/security');
  redirect('/');
}

export async function passwordSignIn(form: FormData) {
  if (!supabaseConfigured()) fail('/sign-in', 'Sign-in isn’t set up here yet.');
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  const password = String(form.get('password') ?? '');
  if (!email || !password) fail('/sign-in', 'Enter your email and password.');
  const { data, error } = await (await supabaseServer()).auth.signInWithPassword({ email, password });
  // One message for every failure, so the form never reveals which emails have accounts.
  if (error || !data.user) fail('/sign-in', error?.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'That email and password don’t match an account.');
  await routeAfterSignIn(data.user!.id);
}

export async function verifyTotp(form: FormData) {
  const code = String(form.get('code') ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) fail('/sign-in/verify', 'Enter the 6-digit code from your authenticator app.');
  const supabase = await supabaseServer();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const totp = factors?.totp?.find((f) => f.status === 'verified');
  if (!totp) redirect('/account/security');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: totp!.id, code });
  if (error) fail('/sign-in/verify', 'That code didn’t work. Codes change every 30 seconds, so try the current one.');
  const { data } = await supabase.auth.getClaims();
  await routeAfterSignIn(data!.claims.sub);
}

export async function setPassword(form: FormData) {
  const password = String(form.get('password') ?? '');
  if (password.length < 12) fail('/account/password', 'Use at least 12 characters.');
  if (password !== String(form.get('confirm') ?? '')) fail('/account/password', 'The two passwords don’t match.');
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) fail('/account/password', 'That password couldn’t be saved. Try a different one.');
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect('/sign-in');
  await routeAfterSignIn(data!.claims.sub);
}

export async function signOut() {
  await clearSession();
  redirect('/sign-in');
}
