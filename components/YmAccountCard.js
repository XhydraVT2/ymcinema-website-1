'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createYmBrowserClient } from '../lib/ym-auth/client';
import YmDeviceManager from './YmDeviceManager';
export default function YmAccountCard({email,membership,userId}) {
  const router=useRouter();
  async function signOut(){await createYmBrowserClient().auth.signOut();router.replace('/login');router.refresh();}
  return <main className="ym-auth-stage"><section className="ym-auth-panel ym-account-panel">
    <div className="ym-auth-brand"><b>YM</b>CINEMA</div>
    <h1>My Account</h1><p>{email}</p>
    <div className="ym-account-values"><div><span>Access status</span><b>{membership?.status || 'Pending administrator approval'}</b></div>
    <div><span>Registered device allowance</span><b>{membership?.max_devices ?? 'Not assigned'}</b></div>
    {membership?.role === 'admin' && <div><span>Concurrent stream allowance</span><b>{membership?.max_streams ?? 'Not assigned'}</b></div>}</div>
    <p className="ym-auth-caption">Manage your registered browsers below. Only your administrator can change account allowances.</p>
    {membership?.role === 'admin' && <Link href="/admin" className="ym-auth-primary ym-auth-inline">Open Admin Dashboard</Link>}
    <button className="ym-auth-text-button" onClick={signOut}>Sign out</button>
    <Link href="/" className="ym-auth-home">Enter YMCINEMA</Link>
  </section>{membership?.status === 'active' && <YmDeviceManager userId={userId} />}</main>;
}
