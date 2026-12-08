import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabaseServer } from '@/lib/supabase';

// Landing point for links in Supabase emails (church invitations, password recovery). The link carries a
// one-time token hash; verifying it signs the person in, then they set a password.
const TYPES = new Set(['invite', 'recovery']);

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const token_hash = searchParams.get('token_hash');
  const type = searchParams.get('type');
  if (token_hash && type && TYPES.has(type)) {
    const { error } = await (await supabaseServer()).auth.verifyOtp({ type: type as EmailOtpType, token_hash });
    if (!error) return NextResponse.redirect(`${origin}/account/password`);
  }
  return NextResponse.redirect(`${origin}/sign-in?err=${encodeURIComponent('That link has expired or was already used. Ask your church admin for a new one.')}`);
}
