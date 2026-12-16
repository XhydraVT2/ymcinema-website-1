'use client';
import { useEffect, useRef } from 'react';

const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  v => v.toString(16).padStart(2, '0')).join('');

async function send(url, body, keepalive = false) {
  const r = await fetch(url, { method: 'POST', cache: 'no-store', keepalive,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await r.json().catch(() => ({}));
  if (!r.ok || result?.ok === false) {
    const error = new Error(result.error || 'Unable to verify viewing access');
    error.status = r.status;
    throw error;
  }
  return result;
}

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function verifyMembership(cancelled){
  let lastError='Membership verification temporarily unavailable. Please try again.';
  // GET only. Recheck transient server/network failures and an unexpected
  // missing session once; never skip the membership or device checks.
  for(let attempt=0;attempt<3;attempt++){
    if(cancelled())throw new Error('Viewing request cancelled.');
    try{
      const response=await fetch('/api/ym-auth/me',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      const me=await response.json().catch(()=>null);
      if(response.ok && me?.signedIn && me.status==='active' && me.id){
        if(me.expires_at && Date.parse(me.expires_at)<=Date.now())throw Object.assign(new Error('Your membership has expired. Check My Account.'),{permanent:true});
        if(cancelled())throw new Error('Viewing request cancelled.');
        return me;
      }
      if(response.ok && me?.signedIn && me.status && me.status!=='unassigned' && me.status!=='active'){
        throw Object.assign(new Error('Your membership is not active. Check My Account.'),{permanent:true});
      }
      if(response.ok && me?.signedIn && me.status==='unassigned'){
        lastError='No active membership found. Check My Account.';
      }else if((response.ok && me?.signedIn===false) || response.status===401){
        lastError='Your session could not be verified. Sign in again if the error continues.';
      }else{
        lastError='Membership verification temporarily unavailable. Please try again.';
      }
    }catch(error){
      if(error.permanent || cancelled())throw error;
      lastError='Membership verification temporarily unavailable. Please try again.';
    }
    if(attempt<2)await delay(attempt===0?350:750);
  }
  throw new Error(lastError);
}
export function useYmPlaybackGate(onRevoked) {
  const state = useRef(null);
  const opening = useRef(false);
  const closing = useRef(Promise.resolve());
  const generation = useRef(0);
  const lostHandler = useRef(onRevoked);
  lostHandler.current = onRevoked;

  async function begin() {
    if (opening.current) return { ok: false, error: 'Checking your device. Please try again.' };
    opening.current = true;
    const attempt = generation.current;
    try {
      await closing.current;
      if (attempt !== generation.current) return {ok:false,error:"Viewing request cancelled."};
      const configRes = await fetch('/api/ym-auth/playback-config', { cache: 'no-store' });
      if (!configRes.ok) throw new Error('Could not verify private access. Try again.');
      const config = await configRes.json();
      if (!config.enforced) return { ok: true };
      if (state.current) {
        const existing = state.current;
        try {
          await send('/api/ym-auth/streams', { action:'heartbeat', session_token:existing });
        } catch (error) {
          // The database has rejected this session. Do not keep retrying the
          // same invalid token on every Watch press.
          if (state.current === existing && [401,403,409].includes(error.status)) state.current = null;
          throw error;
        }
        if (attempt !== generation.current || state.current !== existing) return {ok:false,error:'Viewing request cancelled.'};
        return { ok: true, sessionToken: state.current };
      }
      await verifyMembership(()=>attempt !== generation.current);
      if (attempt !== generation.current) return {ok:false,error:'Viewing request cancelled.'};
      // Playback must verify the signed-in browser, never claim a new slot.
      // In particular, a remotely signed-out browser must not reactivate itself.
      const device = await send('/api/ym-auth/devices', { verifyOnly:true });
      if (attempt !== generation.current) return {ok:false,error:'Viewing request cancelled.'};
      const session = randomToken();
      await send('/api/ym-auth/streams', { action:'start', session_token: session, device_id: device.device_id });
      // Navigation/stop can happen while a start request is in flight.
      // Release any slot that was allocated after the player was closed.
      if (attempt !== generation.current) {
        await send('/api/ym-auth/streams', {action:'stop', session_token: session}, true).catch(()=>{});
        return {ok:false,error:'Viewing request cancelled.'};
      }
      state.current = session;
      return {ok: true, sessionToken: session};
    } catch (e) {
      return {ok: false, error: e.message || 'Playback authorization failed'};
    } finally { opening.current = false; }
  }

  function end() {
    generation.current++;
    const token = state.current;
    state.current = null;
    if (token) closing.current = send('/api/ym-auth/streams', {action:'stop', session_token: token}, true).catch(()=>{});
    return closing.current;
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
