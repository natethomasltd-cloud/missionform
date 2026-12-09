'use client';
import { useEffect, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';

// Supabase's default invitation and password-reset emails (the only ones available without a custom email
// server) verify the link on Supabase, then send the person back here with the session in the URL fragment
// (#access_token=…&refresh_token=…&type=invite). The fragment never reaches the server, so this picks it up in
// the browser, stores the session in cookies the server can read, clears it from the address bar, and moves on.
// Links in the app's own format (/auth/confirm?token_hash=…) keep working too.

const NEXT: Record<string, string> = { invite: '/account/password', recovery: '/account/password' };

export function EmailLinkSignIn({ url, anonKey }: { url: string; anonKey: string }) {
  const [state, setState] = useState<'idle' | 'working' | 'failed'>('idle');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (!hash.has('access_token') && !hash.has('error')) return;
    // Remove the tokens from the address bar and history straight away, whatever happens next.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (hash.has('error')) {
      setState('failed');
      setMessage(/expired|invalid/i.test(hash.get('error_description') ?? '')
        ? 'That link has expired or was already used. Ask your church admin for a new one.'
        : 'That link didn’t work. Ask your church admin for a new one.');
      return;
    }
    setState('working');
    const supabase = createBrowserClient(url, anonKey);
    supabase.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token') ?? '' })
      .then(({ error }) => {
        if (error) { setState('failed'); setMessage('That link has expired or was already used. Ask your church admin for a new one.'); return; }
        window.location.assign(NEXT[hash.get('type') ?? ''] ?? '/');
      });
  }, [url, anonKey]);

  if (state === 'working') return <p className="notice" role="status" style={{ background: 'var(--mf-sunken)', color: 'var(--mf-accent-text)' }}>Signing you in…</p>;
  if (state === 'failed') return <p className="notice danger" role="alert">{message}</p>;
  return null;
}
