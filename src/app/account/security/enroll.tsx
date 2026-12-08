'use client';
import { useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';

// Enrollment runs in the browser, so the QR code and secret never pass through our server or its logs.
export function EnrollTotp({ url, anonKey }: { url: string; anonKey: string }) {
  const [supabase] = useState(() => createBrowserClient(url, anonKey));
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true); setErr(null);
    const { data: list } = await supabase.auth.mfa.listFactors();
    for (const f of list?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
    setBusy(false);
    if (error || !data) return setErr('Setup couldn’t start. Refresh the page and try again.');
    setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factor) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.replace(/\s/g, '') });
    setBusy(false);
    if (error) return setErr('That code didn’t work. Codes change every 30 seconds, so try the current one.');
    window.location.assign('/');
  }

  if (!factor) return (
    <div className="card pad" style={{ display: 'grid', gap: 12 }}>
      {err && <p className="notice danger" role="alert">{err}</p>}
      <button className="btn pri" onClick={start} disabled={busy}>{busy ? 'Starting…' : 'Set up authenticator app'}</button>
    </div>
  );
  return (
    <form onSubmit={verify} className="card pad" style={{ display: 'grid', gap: 16 }}>
      {err && <p className="notice danger" role="alert">{err}</p>}
      <div>
        <strong>1. Scan this code with your authenticator app.</strong>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={factor.qr} alt="QR code for your authenticator app" width={192} height={192} style={{ display: 'block', marginTop: 8, background: '#fff', padding: 8, borderRadius: 10 }} />
        <details className="muted" style={{ marginTop: 8, fontSize: 14 }}>
          <summary>Can’t scan? Enter this key instead</summary>
          <code style={{ wordBreak: 'break-all' }}>{factor.secret}</code>
        </details>
      </div>
      <label className="field"><strong>2. Enter the 6-digit code it shows.</strong>
        <input className="code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} required aria-label="Authentication code" />
      </label>
      <button className="btn pri" disabled={busy}>{busy ? 'Checking…' : 'Turn on two-step sign-in'}</button>
    </form>
  );
}
