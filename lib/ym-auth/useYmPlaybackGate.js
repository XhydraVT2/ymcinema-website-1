'use client';
import { useEffect, useRef } from 'react';
import { ymBrowserDeviceName } from './browser-device';

const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  v => v.toString(16).padStart(2, '0')).join('');

async function send(url, body, keepalive = false) {
  const r = await fetch(url, { method: 'POST', cache: 'no-store', keepalive,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await r.json().catch(() => ({}));
  if (!r.ok || result?.ok === false) throw new Error(result.error || 'Unable to verify viewing access');
  return result;
}

export function useYmPlaybackGate(onRevoked) {
  const state = useRef(null);
  const opening = useRef(false);
  const lostHandler = useRef(onRevoked);
  lostHandler.current = onRevoked;

  async function begin() {
    if (opening.current) return { ok: false, error: 'Checking your device. Please try again.' };
    opening.current = true;
    try {
      const configRes = await fetch('/api/ym-auth/playback-config', { cache: 'no-store' });
      if (!configRes.ok) throw new Error('Could not verify private access. Try again.');
      const config = await configRes.json();
      if (!config.enforced) return { ok: true };
      if (state.current) {
        await send('/api/ym-auth/streams', { action:'heartbeat', session_token:state.current });
        return { ok: true, sessionToken: state.current };
      }
      const meRes = await fetch('/api/ym-auth/me', {cache:'no-store'});
      const me = await meRes.json();
      if (!meRes.ok || !me?.signedIn || me.status !== 'active' || !me.id) throw new Error('Sign in with an active membership first.');
      const token = localStorage.getItem(`ymcinema-device-${me.id}`);
      if (!token) throw new Error('Register this browser under My Account before watching.');
      const device = await send('/api/ym-auth/devices', { token, name: ymBrowserDeviceName() });
      const session = randomToken();
      await send('/api/ym-auth/streams', { action:'start', session_token: session, device_id: device.device_id });
      state.current = session;
      return {ok: true, sessionToken: session};
    } catch (e) {
      return {ok: false, error: e.message || 'Playback authorization failed'};
    } finally { opening.current = false; }
  }

  function end() {
    const token = state.current;
    state.current = null;
    if (token) return send('/api/ym-auth/streams', {action:'stop', session_token: token}, true).catch(()=>{});
    return Promise.resolve();
  }

  useEffect(() => {
    const timer = window.setInterval(async () => {
      const token = state.current;
      if (!token) return;
      try { await send('/api/ym-auth/streams', { action:'heartbeat', session_token:token }); }
      catch { if (state.current === token) { state.current = null; lostHandler.current?.(); } }
    }, 30000);
    const pagehide = () => end();
    window.addEventListener('pagehide',pagehide);
    return () => { clearInterval(timer); window.removeEventListener('pagehide',pagehide); end(); };
  }, []);
  return {begin, end};
}
