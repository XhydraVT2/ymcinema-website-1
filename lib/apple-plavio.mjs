// Isolated experiment for the Apple movie streaming page.
// The private manifest is server-only. No stream conversion or proxying.
export function plavioManifest(value = process.env.STREMIO_PLAVIO_MANIFEST) {
  try {
    const url = new URL(value?.trim());
    if (url.protocol !== "https:" || url.hostname !== "hd.plavio.site" || url.port ||
        url.username || url.password || url.hash || !url.pathname.endsWith("/manifest.json")) return null;
    return url;
  } catch { return null; }
}

export function plavioEndpoint(manifest, videoId) {
  if (!/^(?:tt\d+|tmdb:[1-9]\d{0,8})$/.test(videoId)) throw new Error("Invalid movie ID");
  const url = new URL(manifest);
  url.pathname = url.pathname.slice(0, -"/manifest.json".length) + "/stream/movie/" + encodeURIComponent(videoId) + ".json";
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

// Debug names come from the provider's metadata, never from a guessed URL host.
const knownSourceNames = [
  ["PikaShow", /\bpika[\s_.-]*show\b/i],
  ["MovieDrive", /\bmovie[\s_.-]*drive\b/i],
];
function safeSourceLabel(value) {
  if (typeof value !== "string") return null;
  const label = value.trim();
  if (!label || label.length > 44 || !/^[\p{L}\p{N} ._&()-]+$/u.test(label) ||
      !/\p{L}/u.test(label) || /(?:https?|bearer|token|password|secret|api[ _-]?key|auth)/i.test(label) ||
      /[a-z0-9_-]{16,}/i.test(label) || /^(?:plavio|hls|hd|fhd|uhd|4k|\d+p|stream|video)$/i.test(label)) return null;
  return label;
}
export function plavioSourceName(stream) {
  const explicit = [stream.source, stream.provider, stream.server];
  const metadata = [stream.name, stream.title, stream.description]
    .filter(v => typeof v === "string").join("\n").slice(0, 3000);
  for (const value of [...explicit, metadata]) {
    if (typeof value !== "string") continue;
    const matches = knownSourceNames.filter(([, pattern]) => pattern.test(value)).map(([name]) => name);
    if (matches.length) return matches.join(" / ");
  }
  for (const value of explicit) {
    const safe = safeSourceLabel(value);
    if (safe) return safe;
  }
  // A labeled metadata line is useful even if its source name is unfamiliar.
  for (const line of metadata.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:source|provider|server|host)\s*[:=]\s*(.+)$/i);
    const safe = match && safeSourceLabel(match[1]);
    if (safe) return safe;
  }
  return null;
}

// Only display recognized audio-language metadata, never raw descriptions or URLs.
const audioLanguages = [
  ["Hindi", /\bhindi\b|हिन्दी|हिंदी/i, ["hi", "hin"]],
  ["English", /\benglish\b/i, ["en", "eng"]],
  ["Tamil", /\btamil\b|தமிழ்/i, ["ta", "tam"]],
  ["Telugu", /\btelugu\b|తెలుగు/i, ["te", "tel"]],
  ["Malayalam", /\bmalayalam\b|മലയാളം/i, ["ml", "mal"]],
  ["Kannada", /\bkannada\b|ಕನ್ನಡ/i, ["kn", "kan"]],
  ["Bengali", /\b(?:bengali|bangla)\b|বাংলা/i, ["bn", "ben"]],
  ["Gujarati", /\bgujarati\b|ગુજરાતી/i, ["gu", "guj"]],
  ["Punjabi", /\bpunjabi\b|ਪੰਜਾਬੀ/i, ["pa", "pan"]],
  ["Marathi", /\bmarathi\b|मराठी/i, ["mr", "mar"]],
  ["Urdu", /\burdu\b|اردو/i, ["ur", "urd"]],
  ["Spanish", /\b(?:spanish|español|castellano)\b/i, ["es", "spa"]],
  ["French", /\b(?:french|français)\b/i, ["fr", "fra", "fre"]],
  ["Japanese", /\bjapanese\b/i, ["ja", "jpn"]],
  ["Korean", /\bkorean\b/i, ["ko", "kor"]],
  ["Chinese", /\b(?:chinese|mandarin)\b/i, ["zh", "zho", "chi"]],
  ["Arabic", /\barabic\b/i, ["ar", "ara"]],
  ["Portuguese", /\b(?:portuguese|português)\b/i, ["pt", "por"]],
  ["Italian", /\bitalian\b/i, ["it", "ita"]],
  ["German", /\bgerman\b/i, ["de", "deu", "ger"]],
  ["Russian", /\brussian\b/i, ["ru", "rus"]],
];
function audioValues(value) {
  // Provider metadata is untrusted and optional. Bound depth and total work.
  const pending = [{ value, depth: 0 }];
  const result = [];
  for (let visited = 0; pending.length && visited < 60; visited++) {
    const { value: entry, depth } = pending.pop();
    if (typeof entry === "string") result.push(entry.slice(0, 150));
    else if (Array.isArray(entry) && depth < 3) {
      for (const child of entry.slice(0, 20).reverse()) pending.push({ value: child, depth: depth + 1 });
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      for (const key of ["language", "lang", "name", "label", "code"]) {
        if (typeof entry[key] === "string") result.push(entry[key].slice(0, 150));
      }
    }
  }
  return result;
}
function collectAudio(values, allowCodes = false) {
  const labels = new Set();
  for (const value of values) {
    if (typeof value !== "string" || /https?:|token[=:]|password[=:]/i.test(value)) continue;
    for (const [label, pattern, codes] of audioLanguages) {
      const tokens = value.toLowerCase().split(/[\s,|/;()[\]·+]+/);
      if (pattern.test(value) || (allowCodes && tokens.some(token => codes.includes(token.split("-")[0])))) labels.add(label);
    }
  }
  return [...labels];
}
export function plavioAudioLabel(stream) {
  const explicit = [stream.audioLanguages, stream.audioLanguage, stream.languages, stream.language,
    stream.audio, stream.lang, stream.behaviorHints?.audioLanguages, stream.behaviorHints?.audioLanguage]
    .flatMap(audioValues);
  const metadata = [stream.name, stream.title, stream.description].filter(v => typeof v === "string").join("\n").slice(0, 3000);
  const labeled = metadata.split(/\r?\n/).flatMap(line => {
    const match = line.match(/(?:^|[\s|·])(?:audio(?:\s+languages?)?|languages?|lang|dubbed)\s*[:=]\s*(.*)/i);
    return match ? [match[1]] : [];
  });
  let labels = collectAudio([...explicit, ...labeled], true);
  // Stream names and display metadata may identify language even without a labeled field.
  // Do not infer language from a flag, country or the movie's TMDB metadata.
  if (!labels.length) {
    const fragments = metadata.split(/[\n|·\[\]]/).filter(line => {
      if (/\b(?:subs?|subtitles?)\b/i.test(line) && !/\baudio\b/i.test(line)) return false;
      if (/\b(?:audio|language|dubbed|dual|multi)\b/i.test(line)) return true;
      if (!audioLanguages.some(([, pattern]) => pattern.test(line))) return false;
      if (knownSourceNames.some(([, pattern]) => pattern.test(line)) || /\b(?:1080p|720p|480p|2160p|4k|fhd|hls)\b/i.test(line)) return true;
      // Avoid mistaking a movie title such as "Hindi Medium" for an audio label.
      let residual = line;
      for (const [, pattern] of audioLanguages) residual = residual.replace(pattern, "");
      return !/\p{L}|\p{N}/u.test(residual);
    });
    labels = collectAudio(fragments);
  }
  const flagText = [...explicit, ...labeled, metadata].join(" ");
  const multi = /\b(?:multi[\s-]*audio|multilingual|multi[\s-]*language)\b/i.test(flagText);
  const dual = /\bdual[\s-]*audio\b/i.test(flagText);
  const dubbed = /\b(?:hindi|english|tamil|telugu|malayalam|kannada|bengali|gujarati|punjabi|marathi|urdu|spanish)[\s-]+dubbed\b/i.test(flagText);
  const original = /\boriginal[\s-]*(?:audio|language)\b/i.test(flagText);
  const version = multi ? "Multi Audio" : dual ? "Dual Audio" : dubbed ? "Dubbed" : original ? "Original Audio" : "";
  return [labels.join(" / "), version].filter(Boolean).join(" · ") || null;
}

export async function resolvePlavioHls(videoIds, {
  value = process.env.STREMIO_PLAVIO_MANIFEST, fetcher = fetch, log = () => {}
} = {}) {
  if (!value?.trim()) return { streams: [], state: "not-configured" };
  const manifest = plavioManifest(value);
  if (!manifest) return { streams: [], state: "invalid-config" };
  const requests = [...new Set(videoIds)].filter(id => /^(?:tt\d+|tmdb:[1-9]\d{0,8})$/.test(id));
  const results = await Promise.allSettled(requests.map(async id => {
    const response = await fetcher(plavioEndpoint(manifest, id).toString(), {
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
    const candidates = entries.flatMap(entry => {
      // Keep candidate selection identical to the original working HLS test.
      const candidate = plavioHlsCandidate(entry);
      if (!candidate) return [];
      let sourceName = null;
      let audioLanguage = null;
      // Labels must NEVER cause a playable candidate or its siblings to vanish.
      try { sourceName = plavioSourceName(entry); } catch { /* optional metadata */ }
      try { audioLanguage = plavioAudioLabel(entry); } catch { /* optional metadata */ }
      return [{ ...candidate, sourceName, audioLanguage }];
    });
    log({ received: entries.length, hlsCandidates: candidates.length });
    return candidates;
  }));
  const successful = results.filter(r => r.status === "fulfilled");
  const unique = new Map();
  for (const result of successful) for (const item of result.value) {
    const prior = unique.get(item.url);
    if (!prior) unique.set(item.url, item);
    else unique.set(item.url, { ...prior, sourceName: prior.sourceName || item.sourceName,
      audioLanguage: prior.audioLanguage || item.audioLanguage });
  }
  const streams = [...unique.values()];
  const state = streams.length ? "candidates" : !successful.length ? "unavailable" :
    successful.length < requests.length ? "partial" : "none";
  return { streams, state };
}

// Append only genuinely new candidates, leaving existing Watch choices intact.
export function appendPlavioHls(existing, resolved, firstNumber, max = 20,
  showNames = process.env.STREMIO_PLAVIO_SHOW_SOURCE_NAMES !== "false") {
  const seen = new Set(existing.map(s => s.url));
  const newStreams = [];
  for (const stream of resolved.streams) {
    if (seen.has(stream.url)) continue;
    seen.add(stream.url);
    if (newStreams.length >= max) break;
    const { sourceName, ...playback } = stream;
    const number = firstNumber + newStreams.length;
    const label = showNames ? `Watch ${number} · ${sourceName || "Source not reported"} · HLS test` :
      `Watch ${number} · HLS test`;
    newStreams.push({ ...playback, audioLanguage: playback.audioLanguage || "Language not reported", provider: "HLS test", label });
  }
  const state = resolved.state === "candidates" && !newStreams.length ? "duplicate" : resolved.state;
  return { streams: newStreams, hlsTest: { state, count: newStreams.length } };
}
