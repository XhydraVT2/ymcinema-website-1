'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ymSignOutAndReleaseSlot } from '../lib/ym-auth/signout';
import YmDeviceManager from './YmDeviceManager';
export default function YmAccountCard({email,membership,userId}) {
  const router=useRouter();
  const [leaving,setLeaving]=useState(false), [error,setError]=useState('');
  async function signOut(){
    if(leaving)return;
    setLeaving(true);setError('');
    try { await ymSignOutAndReleaseSlot(); router.replace('/login'); router.refresh(); }
    catch(e){ setError(e.message||'Unable to sign out. Please try again.'); }
    finally{setLeaving(false);}
  }
  return <main className="ym-auth-stage"><section className="ym-auth-panel ym-account-panel">
    <div className="ym-auth-brand"><b>YM</b>CINEMA</div>
    <h1>My Account</h1><p>{email}</p>
    <div className="ym-account-values"><div><span>Access status</span><b>{membership?.status || 'Pending administrator approval'}</b></div>
    <div><span>Signed-in device allowance</span><b>{membership?.role === 'admin' ? 'Unlimited' : membership?.max_devices ?? 'Not assigned'}</b></div>
    {membership?.role === 'admin' && <div><span>Concurrent stream allowance</span><b>{'Unlimited'}</b></div>}</div>
    <p className="ym-auth-caption">Manage your registered browsers below. {membership?.role === 'admin' ? 'Administrators have unlimited devices and simultaneous streams.' : 'Your administrator manages your account allowances.'}</p>
    {membership?.role === 'admin' && <Link href="/admin" className="ym-auth-primary ym-auth-inline">Open Admin Dashboard</Link>}
    <button className="ym-auth-text-button" disabled={leaving} onClick={signOut}>{leaving?'Signing out…':'Sign out'}</button>{error&&<p className="ym-auth-note" role="alert">{error}</p>}
    <Link href="/" className="ym-auth-home">Enter YMCINEMA</Link>
  </section>{membership?.status === 'active' && <YmDeviceManager userId={userId} />}</main>;
}
