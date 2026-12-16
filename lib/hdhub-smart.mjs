// The trial only ranks startup candidates. It never changes an already-playing stream.
const QUALITY = {"4K":2160,"2160P":2160,"1080P":1080,"720P":720,"480P":480,"360P":360};
export function smartCandidateOrder(options, apple = false, diverseProviders = false, qualityFirst = false, preferHdHub = false) {
  const formatTier = item => item.format === "MP4" || item.format === "HLS" ? 0 :
    item.format === "WebM" || item.format === "Stream" ? 1 : 2;
  const qualityDifference = (a,b) => (QUALITY[b.item.quality] || 0)-(QUALITY[a.item.quality] || 0);
  const formatDifference = (a,b) => formatTier(a.item)-formatTier(b.item);
  const ordered = options.map((item,index) => ({item,index}))
    .filter(({item}) => item.url && (!apple || item.format !== "MKV"))
    .sort((a,b) => (preferHdHub ? Number(Boolean(b.item.preferred))-Number(Boolean(a.item.preferred)) : 0) || (qualityFirst
      ? qualityDifference(a,b) || formatDifference(a,b)
      : formatDifference(a,b) || qualityDifference(a,b)) || a.index-b.index)
    .map(({index}) => index);
  if (!diverseProviders) return ordered;
  // Try the highest-ranked stream first, then a different provider where
  // possible, before another stream from an already tried provider.
  const seen = new Set(), first=[], remaining=[];
  for (const index of ordered) {
    const provider = options[index].provider || "";
    if (seen.has(provider)) remaining.push(index);
    else { seen.add(provider); first.push(index); }
  }
  return [...first,...remaining];
}
export const SMART_STARTUP_MS = 5500;
export const SMART_TOTAL_MS = 14000;
export const SMART_MAX_ATTEMPTS = 3;
export function priorityStartupOrder(order, options) {
  const preferred = order.filter(index => options[index]?.preferred);
  const backup = order.filter(index => !options[index]?.preferred);
  // Reserve slots for backups. A long list of failing HDHub files must not
  // consume the entire startup budget before another provider gets a chance.
  return [...preferred.slice(0,2), ...backup.slice(0,2), ...preferred.slice(2), ...backup.slice(2)];
}
export function createSmartRun(order, now = Date.now(), preferHdHub = false) {
  return { order: order.slice(0,preferHdHub ? 4 : SMART_MAX_ATTEMPTS), cursor:0, index: order[0],
    deadline: now + (preferHdHub ? 22000 : SMART_TOTAL_MS), started:false, pending:true, failed:false };
}
export function nextSmartIndex(run, index, now = Date.now()) {
  if (!run || run.pending || run.started || run.failed || run.index !== index) return null;
  if (now >= run.deadline || run.cursor + 1 >= run.order.length) { run.failed = true; return null; }
  run.cursor++;
  run.index = run.order[run.cursor];
  return run.index;
}
export function episodeSelection(seasons, requestedSeason, requestedEpisode) {
  const initial = seasons.find(s => s.number === Number(requestedSeason) && requestedSeason != null && requestedSeason !== "") ??
    seasons.find(s => s.number === 1) ?? seasons.find(s => s.number > 0) ?? seasons[0];
  const ep = Number(requestedEpisode);
  return { season: initial?.number ?? 1, episode: Number.isInteger(ep) && ep >= 1 && ep <= (initial?.count ?? 1) ? ep : 1 };
}
