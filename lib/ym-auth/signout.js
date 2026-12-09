'use client';
import { createYmBrowserClient } from './client';

export async function ymSignOutAndReleaseSlot() {
  // The local token is the durable browser identity. Send it as a fallback
  // because some browsers may omit the HttpOnly device cookie.
  let token = null;
  try {
    const { data: { user } } = await createYmBrowserClient().auth.getUser();
    if (user?.id) token = localStorage.getItem(`ymcinema-device-${user.id}`);
  } catch {}

  const r = await fetch('/api/ym-auth/signout', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status !== 401 && (!r.ok || !j?.ok)) {
    throw new Error(j.error || 'Could not release this device slot. Try again.');
  }

  // Sign out only this browser after release, or when its auth session has
  // already expired (there is no authenticated session left to release).
  const { error } = await createYmBrowserClient().auth.signOut({ scope: 'local' });
  if (error) throw error;
}
