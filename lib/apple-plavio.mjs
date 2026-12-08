// Isolated HLS experiment for the Apple movie and series streaming pages.
// The private manifest is server-only. No stream conversion or proxying.
export function plavioManifest(value = process.env.STREMIO_PLAVIO_MANIFEST) {
  try {
    const url = new URL(value?.trim());
    if (url.protocol !== "https:" || url.hostname !== "hd.plavio.site" || url.port ||
        url.username || url.password || url.hash || !url.pathname.endsWith("/manifest.json")) return null;
    return url;
  } catch { return null; }
}

function validVideoId(videoId, mediaType) {
  if (typeof videoId !== "string") return false;
  if (mediaType === "movie") return /^(?:tt\d+|tmdb:[1-9]\d{0,8})$/.test(videoId);
  if (mediaType === "series") return /^(?:tt\d+|tmdb:[1-9]\d{0,8}):(?:0|[1-9]\d{0,2}):[1-9]\d{0,2}$/.test(videoId);
  return false;
}

export function plavioEndpoint(manifest, videoId, mediaType = "movie") {
  if (!validVideoId(videoId, mediaType)) throw new Error("Invalid video ID");
  const url = new URL(manifest);
  url.pathname = url.pathname.slice(0, -"/manifest.json".length) + "/stream/" + mediaType + "/" + encodeURIComponent(videoId) + ".json";
  return url;
}

export function plavioHlsCandidate(stream) {
  if (!stream || typeof stream.url !== "string") return null;
  let url;
  try { url = new URL(stream.url); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const path = url.pathname.toLowerCase();
  // An explicit direct-file extension overrides a misleading text hint.
  if (/\.(?:mp4|m4v|mkv|webm|avi|mov|mp3)(?:$|\/)/i.test(path)) return null;
  const hint = [stream.name, stream.title, stream.description, stream.format, stream.mimeType, stream.contentType]
    .filter(v => typeof v === "string").join(" ").slice(0, 1500);
  const declaredFormat = url.searchParams.get("format") || "";
  const isHls = /\.m3u8(?:$|\/)/i.test(path) ||
    /^(?:hls|m3u8)$/i.test(declaredFormat) ||
    /\b(?:hls|m3u8|mpegurl)\b/i.test(hint);
  if (!isHls) return null;
  const q = hint.match(/(?:2160p|4k|1080p|720p|480p|360p|\bFHD\b)/i);
  const quality = q ? q[0].toUpperCase().replace("2160P", "4K").replace("FHD", "1080P") : "Video";
  // notWebReady is only a hint. Playback on the target device is the real test.
  return { url: url.href, quality, format: "HLS" };
}

export async function resolvePlavioHls(videoIds, {
  value = process.env.STREMIO_PLAVIO_MANIFEST, fetcher = fetch, log = () => {}, mediaType = "movie"
} = {}) {
  if (!value?.trim()) return { streams: [], state: "not-configured" };
  const manifest = plavioManifest(value);
  if (!manifest) return { streams: [], state: "invalid-config" };
  const requests = [...new Set(videoIds)].filter(id => validVideoId(id, mediaType));
  const results = await Promise.allSettled(requests.map(async id => {
    const response = await fetcher(plavioEndpoint(manifest, id, mediaType).toString(), {
      headers: { Accept: "application/json" }, cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      log({ httpStatus: response.status });
      throw new Error("Provider HTTP error");
    }
    const text = await response.text();
    if (text.length > 1_000_000) throw new Error("Provider response too large");
    const data = JSON.parse(text);
    if (!Array.isArray(data?.streams)) throw new Error("Invalid stream response");
    const entries = data.streams.slice(0, 80);
    const candidates = entries.map(plavioHlsCandidate).filter(Boolean);
    log({ received: entries.length, hlsCandidates: candidates.length });
    return candidates;
  }));
  const successful = results.filter(r => r.status === "fulfilled");
  const unique = new Map();
  for (const result of successful) for (const item of result.value) {
    if (!unique.has(item.url)) unique.set(item.url, item);
  }
  const streams = [...unique.values()];
  const state = streams.length ? "candidates" : !successful.length ? "unavailable" :
    successful.length < requests.length ? "partial" : "none";
  return { streams, state };
}

// Append only genuinely new candidates, leaving existing Watch choices intact.
export function appendPlavioHls(existing, resolved, firstNumber, max = 20) {
  const seen = new Set(existing.map(s => s.url));
  const newStreams = [];
  for (const stream of resolved.streams) {
    if (seen.has(stream.url)) continue;
    seen.add(stream.url);
    if (newStreams.length >= max) break;
    newStreams.push({ ...stream, provider: "HLS test", label: "Watch " + (firstNumber + newStreams.length) + " · HLS test" });
  }
  const state = resolved.state === "candidates" && !newStreams.length ? "duplicate" : resolved.state;
  return { streams: newStreams, hlsTest: { state, count: newStreams.length } };
}
