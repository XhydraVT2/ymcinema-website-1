'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createYmBrowserClient } from '../../lib/ym-auth/client';
export default function YmResetPassword() {
  const router = useRouter();
  const [ready,setReady]=useState(false), [pass,setPass]=useState(''), [message,setMessage]=useState('');
  useEffect(()=>{ let active=true;
    async function check(){
      const supabase=createYmBrowserClient();
      const hash=new URLSearchParams(window.location.hash.slice(1));
      if(hash.get('access_token') && hash.get('refresh_token')) {
        await supabase.auth.setSession({access_token:hash.get('access_token'),refresh_token:hash.get('refresh_token')});
        window.history.replaceState({},'',window.location.pathname);
      }
      const {data:{user}}=await supabase.auth.getUser();
      if(active) setReady(Boolean(user));
    }
    check();return ()=>{active=false};
  },[]);
  async function submit(e){e.preventDefault();const {error}=await createYmBrowserClient().auth.updateUser({password:pass});if(error)setMessage(error.message);else{router.replace('/account');router.refresh()}}
  return <main className="ym-auth-stage"><section className="ym-auth-panel"><div className="ym-auth-brand"><b>YM</b>CINEMA</div><h1>Set a new password</h1>
    {ready?<form onSubmit={submit} className="ym-auth-form"><label htmlFor="ym-reset-password">New password</label><input id="ym-reset-password" type="password" minLength={8} value={pass} onChange={e=>setPass(e.target.value)} required/><button className="ym-auth-primary">Update password</button></form>:<p>If your reset link is expired, request another from the sign-in page.</p>}
    {message&&<p className="ym-auth-note" role="status">{message}</p>}<Link className="ym-auth-home" href="/login">Sign In</Link>
  </section></main>
}
