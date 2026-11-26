import { NextResponse } from "next/server";
import { tmdb } from "../../../lib/tmdb";

// Resolve streams for a validated TMDB movie or a specific TV episode.
// Provider configuration remains on the server; this is not a general-purpose proxy.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "no-store, private" };

function json(payload, status = 200) {
  return NextResponse.json(payload, { status, headers: NO_STORE });
}

function manifests() {
  return [
    { url: process.env.STREMIO_CLOUD_MANIFEST, provider: "Cloud" },
    { url: process.env.DISABLE_PENGUPLAY === "true" ? null : process.env.STREMIO_PENGU_MANIFEST, provider: "PenguPlay" },
    { url: process.env.STREMIO_EXTRA_MANIFEST, provider: "DesiFlix" },
  ].filter(item => item.url && item.url.trim()).map(item => ({ ...item, url: item.url.trim() }));
}

function addonEndpoint(manifest, mediaId, mediaType) {
  const u = new URL(manifest);
  if (u.protocol !== "https:" || !u.pathname.endsWith("/manifest.json") || u.username || u.password) {
    throw new Error("Manifest configuration must be an HTTPS manifest.json URL");
  }
  // Preserve the encoded addon configuration segment (e.g. Pengu's JSON config).
  // Never place it in client-side JavaScript or any API response.
  u.pathname = `${u.pathname.slice(0, -"/manifest.json".length)}/stream/${mediaType}/${encodeURIComponent(mediaId)}.json`;
  u.search = "";
  return u.toString();
}

function qualityOf(value) {
  const match = String(value || "").match(/(?:2160p|4k|1080p|720p|480p|360p)/i);
  return match ? match[0].toUpperCase().replace("2160P", "4K") : "Video";
}

function formatOf(url) {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith(".m3u8")) return "HLS";
    if (pathname.endsWith(".mp4") || pathname.endsWith(".m4v")) return "MP4";
    if (pathname.endsWith(".webm")) return "WebM";
    if (pathname.endsWith(".mkv")) return "MKV";
  } catch {}
  return "Stream";
}

function usableStream(value) {
  if (!value || typeof value.url !== "string") return null;
  let parsed;
  try { parsed = new URL(value.url); } catch { return null; }
  // No torrent/infohash sources, localhost URLs, browser scripts, or mixed content.
  if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
    /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?)$/i.test(parsed.hostname)) return null;
  const info = [value.name, value.title, value.description].filter(Boolean).join(" ");
  return { url: parsed.toString(), quality: qualityOf(info), format: formatOf(parsed.toString()) };
}

async function requestStreams(manifest, mediaId, mediaType) {
  try {
    const response = await fetch(addonEndpoint(manifest, mediaId, mediaType), {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return [];
    // Avoid attempting to process unbounded provider responses.
    const raw = await response.text();
    if (raw.length > 1_000_000) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data.streams) ? data.streams.slice(0, 40).map(usableStream).filter(Boolean) : [];
  } catch { return []; }
}

// Distribute the 24 visible options across configured addons. Without this,
// a provider returning many streams can crowd out later configured addons.
// Order remains Cloud, Pengu, Extra within each round; provider identities
// are never sent to the browser.
function mergeStreamsFairly(groups, limit = 24) {
  const unique = [];
  const seen = new Set();
  const longest = Math.max(0, ...groups.map(group => group.length));
  for (let index = 0; index < longest && unique.length < limit; index++) {
    for (const group of groups) {
      const candidate = group[index];
      if (!candidate || seen.has(candidate.url)) continue;
      seen.add(candidate.url);
      unique.push(candidate);
      if (unique.length >= limit) break;
    }
  }
  return unique;
}

export async function GET(request) {
  if (process.env.ENABLE_TEST_STREAM === "false") return json({ error: "More Streams is unavailable" }, 404);
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") || "";
  const type = searchParams.get("type") || "movie";
  if (!["movie", "tv"].includes(type) || !/^[1-9]\d{0,8}$/.test(id)) return json({ error: "Invalid title" }, 400);

  // Episodes are identified by their parent series' ID plus season and episode.
  // Stremio uses 'series' for TV streams (not TMDB's 'tv').
  const season = searchParams.get("season") || "1";
  const episode = searchParams.get("episode") || "1";
  if (type === "tv" && (!/^(?:0|[1-9]\d{0,2})$/.test(season) || !/^[1-9]\d{0,2}$/.test(episode))) {
    return json({ error: "Invalid episode selection" }, 400);
  }
  const configured = manifests();
  if (!configured.length) return json({ error: "No streaming providers are configured." }, 503);

  let externalId = null;
  try {
    const details = await tmdb(`/${type}/${id}/external_ids`);
    if (typeof details.imdb_id === "string" && /^tt\d+$/.test(details.imdb_id)) externalId = details.imdb_id;
  } catch { /* Some titles only have a TMDB ID. */ }

  const suffix = type === "tv" ? `:${Number(season)}:${Number(episode)}` : "";
  const ids = externalId ? [`${externalId}${suffix}`, `tmdb:${id}${suffix}`] : [`tmdb:${id}${suffix}`];
  const addonType = type === "tv" ? "series" : "movie";
  let results = [];
  for (const mediaId of ids) {
    const fetched = await Promise.all(configured.map(async ({ url, provider }) => {
      const streams = await requestStreams(url, mediaId, addonType);
      return streams.map(stream => ({ ...stream, provider }));
    }));
    results = mergeStreamsFairly(fetched);
    if (results.length) break;
  }
  // Only plain provider names are shown when explicitly enabled for testing.
  // Never send manifest URLs or private provider tokens to the browser.
  const showProviderLabels = process.env.SHOW_STREAM_PROVIDER_NAMES === "true";
  return json({
    streams: results.map(({ provider, ...entry }, index) => {
      const watchLabel = `Watch ${String(index + 1).padStart(2, "0")}`;
      return { ...entry, label: showProviderLabels ? `${watchLabel} · ${provider}` : watchLabel };
    }),
    note: results.length ? null : "No streams available for this selection.",
  });
}
