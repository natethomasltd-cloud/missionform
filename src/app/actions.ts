'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { clearSession, devAuthEnabled, writeDevSession } from '@/lib/session';
import { FICTIONAL_PEOPLE } from '@/lib/fictional';

export async function signInAs(form: FormData) {
  if (!devAuthEnabled()) redirect('/sign-in');
  const id = z.string().uuid().parse(form.get('userId'));
  if (!FICTIONAL_PEOPLE.some((p) => p.userId === id)) redirect('/sign-in');
  await writeDevSession(id);
  redirect('/');
}

export async function signOut() {
  await clearSession();
  redirect('/sign-in');
}
