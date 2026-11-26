import { NextResponse } from "next/server";
import { tmdb } from "../../../lib/tmdb";

// Stremio and the browser are different players. Stremio can obtain subtitles
// from a separate subtitle add-on even when its video stream has no text tracks.
// This endpoint provides that fallback without forwarding arbitrary client URLs.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SUBTITLE_ADDON = "https://opensubtitles-v3.strem.io";
const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_SUBTITLE_BYTES = 3_000_000;

const languageNames = {
  eng: "English", en: "English", hin: "Hindi", hi: "Hindi",
  spa: "Spanish", es: "Spanish", fre: "French", fra: "French", fr: "French",
  por: "Portuguese", pt: "Portuguese", ara: "Arabic", ar: "Arabic",
  ger: "German", deu: "German", de: "German", ita: "Italian", it: "Italian",
  dut: "Dutch", nld: "Dutch", nl: "Dutch", rus: "Russian", ru: "Russian",
  jpn: "Japanese", ja: "Japanese", kor: "Korean", ko: "Korean",
};

function subtitleLanguage(value) {
  const code = String(value || "").trim().toLowerCase().slice(0, 12);
  return { code: code || "und", label: languageNames[code] || (code ? code.toUpperCase() : "Unknown") };
}

function validatedSearch(searchParams) {
  const id = searchParams.get("id") || "";
  const type = searchParams.get("type") || "movie";
  const season = searchParams.get("season") || "1";
  const episode = searchParams.get("episode") || "1";
  if (!/^[1-9]\d{0,8}$/.test(id) || !["movie", "tv"].includes(type)) return null;
  if (type === "tv" && (!/^(?:0|[1-9]\d{0,2})$/.test(season) || !/^[1-9]\d{0,2}$/.test(episode))) return null;
  return { id, type, season, episode };
}

function allowedSubtitleUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") return false;
    if (!url.hostname || url.hostname === "localhost" || url.hostname.endsWith(".local") ||
      url.hostname.endsWith(".internal") || /^\d+(?:\.\d+){3}$/.test(url.hostname) || url.hostname.includes(":")) return false;
    return true;
  } catch { return false; }
}

async function obtainSubtitles({ id, type, season, episode }) {
  let imdbId;
  try {
    const details = await tmdb(`/${type}/${id}/external_ids`);
    if (typeof details.imdb_id === "string" && /^tt\d+$/.test(details.imdb_id)) imdbId = details.imdb_id;
  } catch { /* No IMDb match or TMDB temporarily unavailable. */ }
  if (!imdbId) return [];
  const mediaId = type === "tv" ? `${imdbId}:${Number(season)}:${Number(episode)}` : imdbId;
  const mediaType = type === "tv" ? "series" : "movie";
  try {
    const response = await fetch(`${SUBTITLE_ADDON}/subtitles/${mediaType}/${encodeURIComponent(mediaId)}.json`, {
      headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return [];
    const body = await response.text();
    if (body.length > 500_000) return [];
    const parsed = JSON.parse(body);
    const entries = Array.isArray(parsed.subtitles) ? parsed.subtitles : [];
    const seen = new Set();
    const accepted = [];
    for (const item of entries.slice(0, 160)) {
      if (!item || typeof item.url !== "string" || !allowedSubtitleUrl(item.url)) continue;
      const { code, label } = subtitleLanguage(item.lang);
      const key = `${code}|${item.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      accepted.push({ url: item.url, lang: code, language: label });
    }
    // English first while retaining other available languages.
    accepted.sort((a, b) => Number(b.language === "English") - Number(a.language === "English"));
    return accepted.slice(0, 35).map((item, index) => ({ ...item, index }));
  } catch { return []; }
}

function toWebVtt(text) {
  const clean = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (/^WEBVTT(?:\s|$)/.test(clean)) return clean;
  // Most Stremio subtitle add-ons deliver SRT. The browser <track> element
  // requires WebVTT; convert timestamps while preserving optional cue IDs.
  if (!/\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/.test(clean)) {
    return null; // Unsupported format (e.g. ASS or a compressed/HTML response).
  }
  const converted = clean.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{1,3})(?=\s*-->|\s|$)/g, "$1.$2")
    .replace(/(-->\s*\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g, "$1.$2");
  return `WEBVTT\n\n${converted}`;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const query = validatedSearch(searchParams);
  if (!query) return NextResponse.json({ error: "Invalid video." }, { status: 400, headers: NO_STORE });
  if (process.env.ENABLE_TEST_STREAM === "false") return NextResponse.json({ subtitles: [] }, { status: 404, headers: NO_STORE });

  const found = await obtainSubtitles(query);
  const requestedIndex = searchParams.get("track");
  if (requestedIndex === null) {
    const counts = new Map();
    const subtitles = found.map(({ index, lang, language }) => {
      const number = (counts.get(language) || 0) + 1;
      counts.set(language, number);
      return { index, lang, label: `${language} ${number}` };
    });
    return NextResponse.json({ subtitles }, { headers: NO_STORE });
  }

  if (!/^\d{1,2}$/.test(requestedIndex)) return new Response("Invalid subtitle track", { status: 400, headers: NO_STORE });
  const item = found[Number(requestedIndex)];
  if (!item) return new Response("Subtitle not found", { status: 404, headers: NO_STORE });
  try {
    // Avoid an open proxy: the server picks the URL from the trusted subtitle
    // add-on. The client can only select one of the returned track indices.
    const response = await fetch(item.url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8500),
      headers: { Accept: "text/vtt, text/plain, application/x-subrip, */*" },
    });
    if (!response.ok || Number(response.headers.get("content-length") || 0) > MAX_SUBTITLE_BYTES) {
      return new Response("Subtitle unavailable", { status: 502, headers: NO_STORE });
    }
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_SUBTITLE_BYTES) return new Response("Subtitle too large", { status: 413, headers: NO_STORE });
    const vtt = toWebVtt(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
    if (!vtt) return new Response("Unsupported subtitle format", { status: 415, headers: NO_STORE });
    return new Response(vtt, { headers: { ...NO_STORE, "Content-Type": "text/vtt; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response("Subtitle unavailable", { status: 502, headers: NO_STORE });
  }
}
