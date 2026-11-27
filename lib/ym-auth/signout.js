'use client';
import { createYmBrowserClient } from './client';

export async function ymSignOutAndReleaseSlot() {
  const r=await fetch('/api/ym-auth/signout',{
    method:'POST',credentials:'same-origin',cache:'no-store',
  });
  const j=await r.json().catch(()=>({}));
  if(!r.ok || !j?.ok) throw new Error(j.error || 'Could not release this device slot. Try again.');
  // Local scope signs out THIS browser, never all other approved devices.
  const {error}=await createYmBrowserClient().auth.signOut({scope:'local'});
  if(error) throw error;
}
