'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect,useRef,useState } from 'react';
import { createYmBrowserClient } from '../lib/ym-auth/client';
import { ymSignOutAndReleaseSlot } from '../lib/ym-auth/signout';
export default function YmProfileMenu({ viewerProfilesEnabled = false }) {
  const router=useRouter(),path=usePathname(),ref=useRef(null);
  const [open,setOpen]=useState(false),[profile,setProfile]=useState(null),
    [leaving,setLeaving]=useState(false),[logoutError,setLogoutError]=useState('');
  useEffect(()=>{let alive=true;const supabase=createYmBrowserClient();
    async function load(){try{const r=await fetch('/api/ym-auth/me',{cache:'no-store'});const j=await r.json();if(alive)setProfile(j)}catch{if(alive)setProfile({signedIn:false})}}
    load();const {data:{subscription}}=supabase.auth.onAuthStateChange(()=>{setTimeout(load,0)});
    return ()=>{alive=false;subscription.unsubscribe()};
  },[path]);
  useEffect(()=>{if(!open)return;const listener=e=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false)};document.addEventListener('pointerdown',listener);return()=>document.removeEventListener('pointerdown',listener)},[open]);
  function switchViewer(){
    setOpen(false);
    window.dispatchEvent(new Event("ym-switch-viewer-profile"));
    if(path==="/account" || path.startsWith("/account/") || path==="/admin" || path.startsWith("/admin/")) router.push("/");
  }
  async function logout(){
    if(leaving)return;
    setLeaving(true);setLogoutError('');
    try{await ymSignOutAndReleaseSlot();setOpen(false);router.replace('/login');router.refresh();}
    catch(e){setLogoutError(e.message||'Could not sign out. Please retry.');}
    finally{setLeaving(false);}
  }
  return <div className="ym-profile" ref={ref}>
    {profile?.signedIn?<><button type="button" aria-label="Open account menu" aria-expanded={open} className="ym-profile-trigger" onClick={()=>setOpen(v=>!v)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21c.5-4 3-6 7.5-6s7 2 7.5 6"/></svg></button>
      {open&&<div className="ym-profile-pop"><p className="ym-profile-email">{profile.email}</p>{viewerProfilesEnabled&&<button onClick={switchViewer}>Switch viewer profile</button>}<Link onClick={()=>setOpen(false)} href="/account">My Account</Link>{profile.role==='admin'&&<Link onClick={()=>setOpen(false)} href="/admin">Admin Dashboard</Link>}<button onClick={logout} disabled={leaving}>{leaving?'Signing out…':'Sign out'}</button>{logoutError&&<p role="alert" className="ym-auth-note">{logoutError}</p>}</div>}
    </>:<Link className="ym-profile-trigger" href="/login" title="Sign In" aria-label="Sign In"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21c.5-4 3-6 7.5-6s7 2 7.5 6"/></svg></Link>}
  </div>
}
