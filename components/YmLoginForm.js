'use client';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createYmBrowserClient } from '../lib/ym-auth/client';

export default function YmLoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [reset, setReset] = useState(false);
  const nextParam = params.get('next');
  const next = nextParam?.startsWith('/') && !nextParam.startsWith('//') && !nextParam.includes('\\') ? nextParam : '/';

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setMessage('');
    try {
      const supabase = createYmBrowserClient();
      if (reset) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        setMessage(error ? error.message : 'If the account exists, a password reset message will arrive shortly.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) setMessage('Sign in failed. Check your email and password.');
        else { router.replace(next); router.refresh(); }
      }
    } catch { setMessage('Unable to connect. Please try again.'); }
    finally { setPending(false); }
  }

  return <main className="ym-private-login ym-private-welcome">
    <div className="ym-welcome-noise" aria-hidden="true" />
    <header className="ym-welcome-bar"><Link href="/welcome" className="ym-welcome-wordmark"><span className="ym-welcome-symbol">✦</span> <b>YM</b>CINEMA</Link><Link className="ym-welcome-signin" href="/welcome">Welcome <span aria-hidden="true">↗</span></Link></header>
    <div className="ym-login-grid">
      <section className="ym-login-story" aria-label="YMCINEMA experience">
        <span className="ym-welcome-eyebrow"><span/> CURATED FOR YOUR CINEMA NIGHTS</span>
        <h1>The magic<br/>starts <em>here.</em></h1>
        <p>Step into an exclusive world of entertainment. Your seat is waiting.</p>
        <div className="ym-login-art" aria-hidden="true"><div className="ym-login-ring"/><div className="ym-login-clapper">✦</div></div>
        <div className="ym-login-bottom">YMCINEMA · MOVIES MASTI MAGIC</div>
      </section>
      <section className="ym-login-panel ym-auth-panel">
        <div className="ym-auth-brand"><b>YM</b>CINEMA</div>
        <div className="ym-auth-kicker">INVITATION-ONLY ACCESS</div>
        <h2>{reset ? 'Reset your password' : 'Welcome back.'}</h2>
        <p>{reset ? 'Enter the email address linked to your invitation.' : 'Sign in to continue your cinematic experience.'}</p>
        <form className="ym-auth-form" onSubmit={submit}>
          <label htmlFor="ym-login-email">Email address</label>
          <input id="ym-login-email" type="email" required autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com"/>
          {!reset && <><label htmlFor="ym-login-password">Password</label><input id="ym-login-password" type="password" required autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} placeholder="Your password" /></>}
          <button className="ym-auth-primary" disabled={pending} type="submit">{pending ? 'Please wait…' : reset ? 'Send reset email' : 'Sign In'} <span aria-hidden="true">↗</span></button>
        </form>
        {message && <p className="ym-auth-note" role="status">{message}</p>}
        {params.get('error') && <p className="ym-auth-note">Your invitation link might have expired. Please request another invitation.</p>}
        <button className="ym-auth-text-button" type="button" onClick={()=>{setReset(!reset);setMessage('');}}>{reset ? 'Return to sign in' : 'Forgot password?'}</button>
        <div className="ym-auth-foot">Private membership · Access by invitation only</div>
      </section>
    </div>
  </main>;
}
