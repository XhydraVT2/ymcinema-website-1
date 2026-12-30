// Watch 1, 4, 5 and 6 have existing automatic-resume integrations.
// Watch 3 is manual-seek only; Watch 2 has no verified timeline integration.
export const SMART_WATCHES = Object.freeze([0, 3, 4, 5]);
export const SMART_RESUME_TIMEOUT_MS = 20000;
export const WATCH_PROVIDERS = Object.freeze(["play4u","cinevu","cinezo","vidzen","nxsha","vidrift"]);

export function smartOrder(validImdb, remembered) {
  const order = SMART_WATCHES.filter(i => i !== 0 || validImdb);
  return order.includes(remembered) ? [remembered, ...order.filter(i => i !== remembered)] : order;
}

export function resumeAcknowledged(currentTime, target) {
  return Number.isFinite(currentTime) && Number.isFinite(target) && target > 0 &&
    Math.abs(currentTime - target) <= 15;
}

function preferenceKey(profileId, key) {
  return "ym:smart-resume:v1:" + encodeURIComponent(profileId) + ":" + encodeURIComponent(key);
}
// Preferences are only browser-local, and contain no stream URLs or credentials.
export function readPreferredWatch(storage, profileId, key) {
  if (!storage || !profileId || !key) return null;
  try {
    const value = storage.getItem(preferenceKey(profileId, key));
    if (value === null || !/^[0345]$/.test(value)) return null;
    const i = Number(value);
    return SMART_WATCHES.includes(i) ? i : null;
  } catch { return null; }
}
export function rememberWatch(storage, profileId, key, index) {
  if (!storage || !profileId || !key || !SMART_WATCHES.includes(index)) return;
  try { storage.setItem(preferenceKey(profileId, key), String(index)); } catch {}
}
export function nextSmartWatch(cycle) {
  return cycle.order[cycle.index + 1] ?? null;
}

// Smart Play must see the timeline actually advance. An iframe load, a static
// "ready" timestamp, or a seek jump is not proof of ongoing playback.
export function startupEvidence(previous, currentTime, {paused=false,discontinuity=false}={}) {
  if(!Number.isFinite(currentTime) || currentTime<0)return {baseline:null,confirmed:false};
  if(discontinuity)return {baseline:null,confirmed:false};
  if(previous==null || currentTime<previous || currentTime-previous>15)
    return {baseline:paused?null:currentTime,confirmed:false};
  if(currentTime-previous>=1)return {baseline:currentTime,confirmed:true};
  return {baseline:paused?null:previous,confirmed:false};
}
