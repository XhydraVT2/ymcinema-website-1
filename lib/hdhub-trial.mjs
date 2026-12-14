// Server-side HDHub trial. Only configured HTTPS addon endpoints are fetched.
export function hdHubManifest(value) {
  try {
    const url = new URL(value?.trim());
    if (url.protocol !== "https:" || url.username || url.password ||
        !url.pathname.endsWith("/manifest.json") || url.hash || !publicHost(url.hostname)) return null;
    return url;
  } catch { return null; }
}

function publicHost(host) {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || h.includes(":") || /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(h)) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a,b] = h.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 ||
        a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 ||
        a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19)) return false;
  }
  return true;
}

export function hdHubTrialEnabled(env = process.env) {
  return env.YM_HDHUB_TRIAL_ENABLED === "true" && !!hdHubManifest(env.STREMIO_HDHUB_MANIFEST);
}

// The existing HDHub trial is the default. Backup experiments are explicitly
// selected and never participate in HDHub Smart Play's automatic candidate list.
const DEFAULT_DESIFLIX = "https://manifest.desitvhub.eu.org/manifest.json";
const TRIAL_PROVIDER_IDS = ["hdhub", "desiflix", "penguplay", "apple-auto"];

export function isAppleBrowser(userAgent = "") {
  return /iPad|iPhone|iPod/i.test(userAgent) || (
    /Macintosh/i.test(userAgent) && /Safari/i.test(userAgent) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|Opera|FxiOS|Firefox/i.test(userAgent)
  );
}

export function defaultTrialProvider(userAgent = "", env = process.env) {
  return isAppleBrowser(userAgent) && resolveTrialProvider("apple-auto", env) ? "apple-auto" : "hdhub";
}

export function resolveTrialProvider(id = "hdhub", env = process.env) {
  if (!hdHubTrialEnabled(env) || !TRIAL_PROVIDER_IDS.includes(id)) return null;
  if (id === "apple-auto") {
    if (env.YM_APPLE_AUTO_ENABLED === "false") return null;
    // Apple auto is an independent trial. The manual backup toggle hides the
    // two individual tabs without changing the Apple compatibility lookup.
    const appleEnv = {...env, YM_HDHUB_BACKUP_TEST_ENABLED:"true"};
    const standard = ["hdhub","desiflix","penguplay"].map(key => resolveTrialProvider(key,appleEnv)).filter(Boolean);
    const extra = [
      {id:"plavio",label:"Plavio",manifest:env.STREMIO_PLAVIO_MANIFEST},
      {id:"apple",label:"Apple",manifest:env.STREMIO_APPLE_MANIFEST},
      {id:"cloud",label:"Cloud",manifest:env.STREMIO_CLOUD_MANIFEST},
    ];
    // Prefer Apple/Plavio in an otherwise equal ranking. A manifest placed in
    // two slots is fetched only once. Never send manifest URLs to the browser.
    const unique = new Map();
    for (const source of [...extra,...standard]) {
      const config = hdHubManifest(source.manifest);
      if (config && !unique.has(config.href)) unique.set(config.href,{...source,manifest:source.manifest.trim()});
    }
    return {id,label:"Apple",sources:[...unique.values()],compatibleOnly:true};
  }
  if (id !== "hdhub" && env.YM_HDHUB_BACKUP_TEST_ENABLED === "false") return null;
  const entry = id === "hdhub"
    ? { id, label: "HDHub", manifest: env.STREMIO_HDHUB_MANIFEST }
    : id === "desiflix"
      ? { id, label: "DesiFlix", manifest: env.STREMIO_DESIFLIX_MANIFEST?.trim() || env.STREMIO_EXTRA_MANIFEST?.trim() || DEFAULT_DESIFLIX }
      : { id, label: "PenguPlay", manifest: env.STREMIO_PENGU_MANIFEST };
  return hdHubManifest(entry.manifest) ? {...entry, manifest: entry.manifest.trim()} : null;
}

export function publicTrialProviders(env = process.env) {
  return TRIAL_PROVIDER_IDS.map(id => resolveTrialProvider(id, env)).filter(Boolean)
    .map(({id,label}) => ({id,label}));
}

export function validMediaSelection({ type, id, season = "1", episode = "1" }) {
  return (type === "movie" || type === "tv") && /^[1-9]\d{0,8}$/.test(id) &&
    (type === "movie" || (/^(?:0|[1-9]\d{0,2})$/.test(season) && /^[1-9]\d{0,2}$/.test(episode)));
}

export function hdHubEndpoint(manifest, videoId, mediaType) {
  const base = hdHubManifest(manifest);
  const idPattern = mediaType === "movie" ? /^(?:tt\d{1,12}|tmdb:[1-9]\d{0,8})$/ :
    mediaType === "series" ? /^(?:tt\d{1,12}|tmdb:[1-9]\d{0,8}):(?:0|[1-9]\d{0,2}):[1-9]\d{0,2}$/ : null;
  if (!base || !idPattern?.test(videoId)) throw new Error("Invalid stream configuration");
  base.pathname = base.pathname.slice(0, -"/manifest.json".length) + "/stream/" + mediaType + "/" + encodeURIComponent(videoId) + ".json";
  return base.href;
}

function formatOf(url, hint) {
  // Prefer an actual file extension to any provider label.
  const path = url.pathname.toLowerCase();
  for (const [re, format] of [[/\.m3u8(?:$|\/)/,"HLS"],[/\.(mp4|m4v|mov)(?:$|\/)/,"MP4"],[/\.mkv(?:$|\/)/,"MKV"],[/\.webm(?:$|\/)/,"WebM"],[/\.(avi|ts|flv|wmv)(?:$|\/)/,"Unsupported"]]) {
    if (re.test(path)) return format;
  }
  const declared = [url.searchParams.get("format"), hint].join(" ");
  if (/\b(?:m3u8|hls|mpegurl)\b/i.test(declared)) return "HLS";
  if (/\b(?:matroska|mkv)\b/i.test(declared)) return "MKV";
  if (/\b(?:mp4|m4v)\b/i.test(declared)) return "MP4";
  if (/\bwebm\b/i.test(declared)) return "WebM";
  return "Stream";
}

export function hdHubCandidate(stream) {
  if (!stream || typeof stream.url !== "string" || stream.url.length > 8192) return null;
  let url;
  try { url = new URL(stream.url); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || !publicHost(url.hostname)) return null;
  // Only direct browser playback. No torrent, external-player or custom-header proxy.
  if (stream.behaviorHints?.proxyHeaders && Object.keys(stream.behaviorHints.proxyHeaders).length) return null;
  const hint = [stream.name, stream.title, stream.description, stream.format, stream.mimeType, stream.contentType, stream.behaviorHints?.filename]
    .filter(v => typeof v === "string").join(" ").slice(0, 2500);
  const q = hint.match(/\b(?:2160p|4k|1080p|720p|480p|360p|fhd)\b/i)?.[0]?.toUpperCase();
  const quality = q === "2160P" ? "4K" : q === "FHD" ? "1080P" : q || "Video";
  const format = formatOf(url, hint);
  if (format === "Unsupported") return null;
  return { url: url.href, quality, format };
}

async function limitedJson(response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = "", bytes = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1_000_000) { await reader.cancel(); return null; }
      text += decoder.decode(value, {stream:true});
    }
    return JSON.parse(text + decoder.decode());
  } finally { reader.releaseLock(); }
}

export function isAppleCompatibleCandidate(stream) {
  return stream?.format === "HLS" || stream?.format === "MP4";
}

export async function resolveHdHubStreams({ manifest, ids, mediaType, fetcher = fetch, timeout = 5500, compatibleOnly = false }) {
  const groups = await Promise.all([...new Set(ids)].map(async id => {
    try {
      const response = await fetcher(hdHubEndpoint(manifest, id, mediaType), {
        headers: {Accept:"application/json"}, cache:"no-store", redirect:"error",
        signal:AbortSignal.timeout(timeout)
      });
      if (!response.ok) return null;
      const data = await limitedJson(response);
      if (!Array.isArray(data?.streams)) return null;
      return data.streams.slice(0, 100).map(hdHubCandidate).filter(stream =>
        stream && (!compatibleOnly || isAppleCompatibleCandidate(stream)));
    } catch { return null; }
  }));
  // Dedupe without exposing addon configuration or provider descriptions.
  const options = new Map();
  for (const group of groups) for (const stream of group || []) {
    if (!options.has(stream.url)) options.set(stream.url, stream);
  }
  const streams = [...options.values()].slice(0, 60).map((s,i) => ({...s, label:"Watch " + String(i+1).padStart(2,"0")}));
  return { streams, unavailable: groups.every(group => group === null) };
}
