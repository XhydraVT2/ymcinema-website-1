// Server-side HighFly adapter. Never import this module into a client component.
const MANIFEST_SUFFIX = "/manifest.json";
const safeText = (v, max = 250) => typeof v === "string" ? v.trim().slice(0, max) : "";
const validId = (id) => typeof id === "string" && id.length > 0 && id.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(id);
const words = (v) => safeText(v, 1000).toLowerCase().replace(/[_-]+/g, " ");

export function manifestUrl(value = process.env.STREMIO_LIVE_TV_MANIFEST) {
  try {
    const url = new URL(value?.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !url.pathname.endsWith(MANIFEST_SUFFIX) || url.hash) return null;
    return url;
  } catch { return null; }
}

export function endpoint(manifest, resource, id) {
  if (!validId(id) || !["catalog", "stream"].includes(resource)) throw new Error("Invalid resource");
  const url = new URL(manifest);
  // Preserve both the tokenized path and any query-based configuration.
  url.pathname = url.pathname.slice(0, -MANIFEST_SUFFIX.length) + "/" + resource + "/sport/" + encodeURIComponent(id) + ".json";
  return url;
}

async function readJson(url, fetcher) {
  const res = await fetcher(url.toString(), {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("Provider HTTP " + res.status);
  return res.json();
}

function category(catalog) {
  const name = words(catalog.name);
  const id = words(catalog.id);
  if (/\bcricket\b/.test(name + " " + id)) return "cricket";
  if (/\blive now\b/.test(name + " " + id) || /^(?:sports )?live$/.test(id)) return "live";
  if (/\btoday\b/.test(name + " " + id)) return "today";
  return "other";
}

function eventTime(meta) {
  for (const value of [meta.startTime, meta.startDate, meta.released, meta.releaseInfo, meta.start, meta.date]) {
    // A date without a time zone is not reliable enough to infer live/upcoming status.
    if (typeof value !== "string" || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) continue;
    const time = Date.parse(value);
    if (Number.isFinite(time)) return time;
  }
  return null;
}

function explicitStatus(meta) {
  const status = words(meta.status || meta.eventStatus);
  if (meta.isLive === true || /^(live|live now|in progress|ongoing)$/.test(status)) return "live";
  if (/^(upcoming|scheduled|not started)$/.test(status)) return "upcoming";
  if (/^(ended|finished|completed|cancelled|canceled|postponed)$/.test(status)) return "ended";
  return "unknown";
}

export function groupEvents(results, now = Date.now()) {
  const merged = new Map();
  for (const { catalog, metas } of results) {
    const cat = category(catalog);
    for (const meta of metas) {
      if (!meta || !validId(meta.id)) continue;
      const title = safeText(meta.name || meta.title);
      if (!title) continue;
      const previous = merged.get(meta.id);
      const detail = [title, safeText(meta.description, 1000), safeText(meta.sport), safeText(meta.category),
        ...(Array.isArray(meta.genres) ? meta.genres.filter(v => typeof v === "string") : [])].join(" ");
      const e = previous || { id: meta.id, title, sports: [], cricket: false, live: false, explicit: "unknown", start: null, detail: "" };
      e.detail += " " + detail;
      if (cat === "cricket" || /\bcricket\b/i.test(detail)) e.cricket = true;
      if (cat === "live") e.live = true;
      if (cat === "other") e.sports.push(safeText(catalog.name || catalog.id, 60));
      const status = explicitStatus(meta);
      if (status !== "unknown" && (e.explicit === "unknown" || status === "live" || status === "ended")) e.explicit = status;
      e.start ??= eventTime(meta);
      merged.set(meta.id, e);
    }
  }
  const events = [...merged.values()].map(e => {
    const status = e.explicit === "ended" ? "ended" : e.live || e.explicit === "live" ? "live" :
      e.explicit !== "unknown" ? e.explicit : e.start !== null && e.start > now ? "upcoming" : "unknown";
    return { id: e.id, title: e.title, sport: e.cricket ? "Cricket" : e.sports[0] || "Sports",
      status, start: e.start, cricket: e.cricket, detail: e.detail };
  });
  const sort = (a, b) => (a.status === "live" ? 0 : a.status === "upcoming" ? 1 : 2) -
    (b.status === "live" ? 0 : b.status === "upcoming" ? 1 : 2) ||
    (a.start ?? Infinity) - (b.start ?? Infinity) || a.title.localeCompare(b.title);
  const cricket = events.filter(e => e.cricket).sort(sort);
  const publicEvent = ({ id, title, sport, status, start }) => ({ id, title, sport, status, start });
  const groups = [
    ["india", "India Matches", cricket.filter(e => /\b(?:india|indian national team|team india)\b/i.test(e.detail))],
    ["cricket-live", "Cricket Live Now", cricket.filter(e => e.status === "live")],
    ["cricket-upcoming", "Upcoming Cricket", cricket.filter(e => e.status === "upcoming")],
    ["ipl", "IPL", cricket.filter(e => /\b(?:ipl|indian premier league)\b/i.test(e.detail))],
    ["icc", "ICC Tournaments", cricket.filter(e => /\b(?:icc|cricket world cup|champions trophy|world test championship|t20 world cup)\b/i.test(e.detail))],
    ["international", "International Cricket", cricket.filter(e => /\b(?:international|test match|test series|odi|one day international|t20i|world cup)\b/i.test(e.detail))],
    ["all-cricket", "All Cricket", cricket],
    ["other", "Other Sports", events.filter(e => !e.cricket).sort(sort)]
  ];
  return { featured: cricket.find(e => e.status === "live") ? publicEvent(cricket.find(e => e.status === "live")) : null,
    groups: groups.map(([id, title, items]) => ({ id, title, events: items.map(publicEvent) })) };
}

export async function loadCatalog(manifest, fetcher = fetch, now = Date.now()) {
  const data = await readJson(manifest, fetcher);
  if (!Array.isArray(data?.catalogs)) throw new Error("Invalid sports manifest");
  const catalogs = [...new Map(data.catalogs.filter(c => c?.type === "sport" && validId(c.id)).map(c => [c.id, c])).values()].slice(0, 24);
  if (!catalogs.length) throw new Error("No sports catalogs in manifest");
  const settled = await Promise.allSettled(catalogs.map(async catalog => {
    const data = await readJson(endpoint(manifest, "catalog", catalog.id), fetcher);
    if (!Array.isArray(data?.metas)) throw new Error("Invalid catalog");
    return { catalog, metas: data.metas };
  }));
  const results = settled.filter(r => r.status === "fulfilled").map(r => r.value);
  if (!results.length) throw new Error("All sport catalogs unavailable");
  // No raw provider errors, manifest URLs, or tokens in the response or logs.
  return { ...groupEvents(results, now), partial: results.length !== catalogs.length };
}

export async function loadStreams(manifest, id, fetcher = fetch, diagnostic = () => {}) {
  const data = await readJson(endpoint(manifest, "stream", id), fetcher);
  if (!Array.isArray(data?.streams)) throw new Error("Invalid stream response");
  const seen = new Set();
  return data.streams.flatMap(stream => {
    if (typeof stream?.url !== "string") return [];
    let url;
    try { url = new URL(stream.url); } catch { return []; }
    if (url.protocol !== "https:" || url.username || url.password || seen.has(url.href)) return [];
    const hint = [stream.name, stream.title, stream.description, stream.format].filter(v => typeof v === "string").join(" ");
    const format = /\.m3u8(?:$|[/?#])/i.test(url.pathname) || /\b(?:HLS|m3u8)\b/i.test(hint) ? "HLS" :
      /\.(?:mp4|m4v)$/i.test(url.pathname) ? "MP4" : null;
    if (!format) return [];
    // notWebReady is a hint, not a reason to reject a direct HTTPS HLS source.
    const q = hint.match(/\b(?:2160p|4k|1080p|720p|480p|360p|FHD|UHD|HD|SD)\b/i);
    const quality = q ? ({ FHD: "1080p", UHD: "4K", HD: "HD", SD: "SD", "2160P": "4K" }[q[0].toUpperCase()] || q[0].toLowerCase()) : null;
    seen.add(url.href);
    diagnostic({ source: safeText(stream.name, 100), format, notWebReady: stream.behaviorHints?.notWebReady === true });
    return [{ url: url.href, format, quality }];
  }).map((s, i) => ({ ...s, label: "Watch " + (i + 1) }));
}
