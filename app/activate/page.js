'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createYmBrowserClient } from '../../lib/ym-auth/client';
import { registerYmBrowserAtSignIn, ymDeviceDenialMessage } from '../../lib/ym-auth/browser-device';

export default function YmActivate() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [deviceDenied, setDeviceDenied] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = createYmBrowserClient();
      // Backwards compatibility for older Supabase invitation email links.
      const hash = new URLSearchParams(window.location.hash.slice(1));
      if (hash.get('access_token') && hash.get('refresh_token')) {
        await supabase.auth.setSession({ access_token: hash.get('access_token'), refresh_token: hash.get('refresh_token') });
        window.history.replaceState({}, '', window.location.pathname);
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (active) { setEmail(user?.email || ''); setReady(true); }
    }
    load();
    return ()=> { active = false; };
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (password.length < 8) { setMessage('Use at least 8 characters.'); return; }
    if (password !== confirm) { setMessage('Passwords do not match.'); return; }
    setPending(true); setMessage('');
    const supabase = createYmBrowserClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) { setMessage(error.message); setPending(false); return; }
    try {
      const { data: { user } } = await supabase.auth.getUser();
      await registerYmBrowserAtSignIn(user?.id);
      router.replace('/account');
      router.refresh();
    } catch (deviceError) {
      try { await supabase.auth.signOut({ scope: 'local' }); } catch {}
      setDeviceDenied(true);
      setMessage(ymDeviceDenialMessage(deviceError));
      setPending(false);
    }
  }

  return <main className="ym-auth-stage"><section className="ym-auth-panel">
    <div className="ym-auth-brand"><b>YM</b>CINEMA</div>
    <div className="ym-auth-kicker">EXCLUSIVE INVITATION</div>
    <h1>You're invited.</h1>
    {!ready ? <p>Verifying your invitation…</p> : !email ? <>
      <p>This link is invalid or has expired. Ask the administrator to resend your invitation.</p>
      <Link className="ym-auth-home" href="/login">Go to Sign In</Link>
    </> : <>
      <p>Welcome, <strong>{email}</strong>. Create your password to activate your account.</p>
      {!deviceDenied && <form className="ym-auth-form" onSubmit={submit}>
        <label htmlFor="ym-new-password">Create password</label>
        <input type="password" id="ym-new-password" autoComplete="new-password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} />
        <label htmlFor="ym-confirm-password">Confirm password</label>
        <input type="password" id="ym-confirm-password" autoComplete="new-password" minLength={8} required value={confirm} onChange={e=>setConfirm(e.target.value)} />
        <button className="ym-auth-primary" disabled={pending}>{pending ? 'Activating…' : 'Activate My Account'}</button>
      </form>}
      {deviceDenied ? <div className="ym-auth-device-denied" role="alert">
        <span className="ym-auth-device-denied-symbol" aria-hidden="true">✕</span>
        <strong>Sorry, this device cannot be activated.</strong>
        <p>{message}</p>
        <Link href="/login" className="ym-auth-home">Return to Sign In</Link>
      </div> : message && <p className="ym-auth-note" role="status">{message}</p>}
    </>}
  </section></main>;
}
