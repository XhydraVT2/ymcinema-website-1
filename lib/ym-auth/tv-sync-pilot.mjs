export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^(?:tt[0-9]{1,12}|[1-9][0-9]{0,9})$/;
const MAX_MS = 7 * 24 * 60 * 60 * 1000;
const boundedInt = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
function cleanMedia(item, isProgress) {
  if (!object(item) || !ID.test(String(item.id)) || !['movie','tv'].includes(item.kind)
      || typeof item.title !== 'string') return null;
  const id = String(item.id);
  const title = item.title.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0,160);
  if (!title) return null;
  let key = item.kind + ':' + id;
  if (!isProgress) return item.key === key ? {key,id,kind:item.kind,title} : null;
  if (!boundedInt(item.positionMs,1,MAX_MS) || !boundedInt(item.durationMs,1,MAX_MS)
      || item.positionMs >= item.durationMs) return null;
  let season = null, episode = null;
  if (item.kind === 'tv') {
    if (!boundedInt(item.season,0,9999) || !boundedInt(item.episode,1,9999)) return null;
    season = item.season; episode = item.episode; key += ':' + season + ':' + episode;
  }
  if (item.key !== key) return null;
  return {key,id,kind:item.kind,title,season,episode,positionMs:item.positionMs,durationMs:item.durationMs};
}
export function normalizeSnapshot(body) {
  if (!object(body) || !Array.isArray(body.progress) || !Array.isArray(body.watchlist)
      || body.progress.length > 10 || body.watchlist.length > 15) return null;
  function clean(items, isProgress) {
    const normalized = items.map(item => cleanMedia(item,isProgress));
    if (normalized.some(x=>!x) || new Set(normalized.map(x=>x.key)).size !== normalized.length) return null;
    return normalized;
  }
  const progress = clean(body.progress,true), watchlist = clean(body.watchlist,false);
  return progress && watchlist ? {progress,watchlist} : null;
}
export function createReply(snapshot, key) {
  if (typeof key !== 'string') return null;
  const item = snapshot?.progress?.find?.(r => r.key === key);
  if (!item) return null;
  return {key:item.key,title:item.title,positionMs:item.positionMs,durationMs:item.durationMs};
}
