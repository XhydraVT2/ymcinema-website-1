'use client';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createYmBrowserClient } from '../lib/ym-auth/client';

export default function YmLogin() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [reset, setReset] = useState(false);
  const nextParam = params.get('next');
  const next = nextParam?.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/account';

  async function submit(e) {
    e.preventDefault();
    if (pending) return;
    setPending(true); setMessage('');
    const supabase = createYmBrowserClient();
    if (reset) {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      setMessage(error ? error.message : 'If this invited account exists, you will receive a password reset email.');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setMessage('Sign in failed. Check your email and password.');
      else { router.replace(next); router.refresh(); }
    }
    setPending(false);
  }

  return <main className="ym-auth-stage">
    <section className="ym-auth-panel">
      <div className="ym-auth-brand"><b>YM</b>CINEMA</div>
      <div className="ym-auth-kicker">PRIVATE CINEMA EXPERIENCE</div>
      <h1>{reset ? 'Reset your password' : 'Welcome back.'}</h1>
      <p>{reset ? 'Enter the email associated with your invitation.' : 'Sign in to your personal cinema experience.'}</p>
      <form onSubmit={submit} className="ym-auth-form">
        <label htmlFor="ym-login-email">Email address</label>
        <input id="ym-login-email" type="email" value={email} autoComplete="email" required onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" />
        {!reset && <><label htmlFor="ym-login-password">Password</label>
          <input id="ym-login-password" type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password" /></>}
        <button className="ym-auth-primary" disabled={pending}>{pending ? 'Please wait…' : reset ? 'Send reset email' : 'Sign In'}</button>
      </form>
      {message && <p className="ym-auth-note" role="status">{message}</p>}
      {params.get('error') && <p className="ym-auth-note">Your invitation link may have expired. Please request a new invitation.</p>}
      <button className="ym-auth-text-button" onClick={()=>{setReset(v=>!v);setMessage('')}}>{reset ? 'Return to sign in' : 'Forgot password?'}</button>
      <div className="ym-auth-foot">Private access by invitation only. No public signup.</div>
      <Link href="/" className="ym-auth-home">Back to YMCINEMA</Link>
    </section>
  </main>;
}
