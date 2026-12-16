const QUALITY = {"4K":2160,"2160P":2160,"1080P":1080,"720P":720,"480P":480,"360P":360};
const formatTier = item => ["MP4","HLS"].includes(item.format) ? 0 : ["WebM","Stream"].includes(item.format) ? 1 : 2;
export function mergeMoreStreams(preferred, ...backups) {
  const seen = new Set();
  const result = [];
  const add = (entries, priority) => {
    const sorted = [...entries].sort((a,b) => (QUALITY[b.quality] || 0)-(QUALITY[a.quality] || 0) || formatTier(a)-formatTier(b));
    for (const item of sorted) {
      if (!item?.url || seen.has(item.url)) continue;
      seen.add(item.url);
      result.push({url:item.url, quality:item.quality, format:item.format, preferred:priority, label:"Watch "+String(result.length+1).padStart(2,"0")});
    }
  };
  add(preferred,true);
  add(backups.flat(),false);
  return result;
}

export async function readStreamResponse(handler, request) {
  try {
    const response = await handler(request);
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.streams) ? data.streams : [];
  } catch { return []; }
}
