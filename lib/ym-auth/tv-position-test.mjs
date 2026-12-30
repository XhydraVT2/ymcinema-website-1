const MAX_MS=7*24*60*60*1000;
const int=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
// Durations alone cannot prove identical cuts. Treat material discrepancies as
// unsafe to resume; allow only a bounded difference for intros and metadata rounding.
export function durationCompatible(tvMs, webMs) {
  if (!int(tvMs,1,MAX_MS)||!int(webMs,1,MAX_MS)) return false;
  const tolerance=Math.max(5000,Math.min(120000,Math.round(tvMs*0.01)));
  return Math.abs(tvMs-webMs)<=tolerance;
}
