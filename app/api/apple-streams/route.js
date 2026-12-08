
import { NextResponse } from "next/server";
import { tmdb } from "../../../lib/tmdb";
import { resolvePlavioHls, appendPlavioHls } from "../../../lib/apple-plavio.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

const json = (data, status = 200) =>
  NextResponse.json(data, { status, headers: HEADERS });

// --------------------------------------------------
// APPLE MANIFESTS: PENGUPLAY + DESIFLIX
// --------------------------------------------------

function configuredManifests() {
  const candidates = [
    {
      value: process.env.STREMIO_APPLE_MANIFEST,
      provider: "PenguPlay",
    },
    {
      value:
        process.env.STREMIO_EXTRA_MANIFEST ||
        "https://manifest.desitvhub.eu.org/manifest.json",
      provider: "DesiFlix",
    },
  ];

  return candidates.flatMap(({ value, provider }) => {
    if (!value) {
      console.error("[Apple Streams] Missing manifest:", provider);
      return [];
    }

    try {
      const url = new URL(value.trim());

      const allowedHost =
        provider === "PenguPlay"
          ? url.hostname === "pengu.uk"
          : true;

      if (
        url.protocol !== "https:" ||
        !allowedHost ||
        url.port ||
        url.username ||
        url.password ||
        !url.pathname.endsWith("/manifest.json")
      ) {
        console.error("[Apple Streams] Invalid manifest:", provider);
        return [];
      }

      return [{ url, provider }];
    } catch {
      console.error("[Apple Streams] Could not parse manifest:", provider);
      return [];
    }
  });
}

function streamEndpoint(manifest, mediaType, mediaId) {
  const url = new URL(manifest.toString());

  url.pathname =
    `${url.pathname.slice(0, -"/manifest.json".length)}` +
    `/stream/${mediaType}/${encodeURIComponent(mediaId)}.json`;

  url.search = "";

  return url.toString();
}

function qualityOf(text) {
  const q = String(text || "").match(
    /(?:2160p|4k|1080p|720p|480p|360p)/i
  );

  return q
    ? q[0].toUpperCase().replace("2160P", "4K")
    : "Video";
}

function formatOf(url, hint = "") {
  let path;

  try {
    const parsed = new URL(url);
    path =
      `${parsed.pathname} ${parsed.searchParams.get("format") || ""}`
        .toLowerCase();
  } catch {
    return null;
  }

  if (/\.m3u8(?:$|[/?#\s])/i.test(path)) return "HLS";
  if (/\.(?:mp4|m4v)(?:$|[/?#\s])/i.test(path)) return "MP4";

  if (/\.(?:mkv|webm|avi|mov)(?:$|[/?#\s])/i.test(path)) {
    return null;
  }

  if (/\b(?:hls|m3u8)\b/i.test(hint)) return "HLS";
  if (/\b(?:mp4|m4v)\b/i.test(hint)) return "MP4";

  return null;
}

function usableStream(s, provider) {
  if (!s || typeof s.url !== "string") return null;

  let parsed;

  try {
    parsed = new URL(s.url);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password
  ) {
    return null;
  }

  const hint = [s.name, s.title, s.description]
    .filter((v) => typeof v === "string")
    .join(" ")
    .slice(0, 1000);

  const format = formatOf(parsed.toString(), hint);

  if (!format) return null;

  return {
    url: parsed.toString(),
    quality: qualityOf(hint),
    format,
    provider,
  };
}

async function requestStreams(manifest, provider, mediaType, mediaId) {
  try {
    const endpoint = streamEndpoint(
      manifest,
      mediaType,
      mediaId
    );

    const resp = await fetch(endpoint, {
      headers: {
        Accept: "application/json",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        Referer: `${manifest.origin}/`,
        Origin: manifest.origin,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!resp.ok) {
      console.error("[Apple Streams] Provider HTTP error:", {
        provider,
        status: resp.status,
      });
      return [];
    }

    const raw = await resp.text();

    if (raw.length > 1_000_000) {
      console.error("[Apple Streams] Provider response too large:", provider);
      return [];
    }

    const payload = JSON.parse(raw);

    const received = Array.isArray(payload.streams)
      ? payload.streams.slice(0, 80)
      : [];

    const usable = received
      .map((s) => usableStream(s, provider))
      .filter(Boolean);

    console.log("[Apple Streams] Provider diagnostic:", {
      provider,
      received: received.length,
      usable: usable.length,
    });

    return usable;
  } catch (error) {
    console.error("[Apple Streams] Request failed:", {
      provider,
      name: error?.name,
      message: error?.message,
    });

    return [];
  }
}

// --------------------------------------------------
// APPLE STREAMS API
// --------------------------------------------------

export async function GET(request) {
  if (process.env.ENABLE_TEST_STREAM === "false") {
    return json(
      { error: "Apple streaming is unavailable" },
      404
    );
  }

  const manifests = configuredManifests();

  const p = new URL(request.url).searchParams;

  const id = p.get("id") || "";
  const type = p.get("type") || "movie";
  const season = p.get("season") || "1";
  const episode = p.get("episode") || "1";

  if (
    !["movie", "tv"].includes(type) ||
    !/^[1-9]\d{0,8}$/.test(id)
  ) {
    return json({ error: "Invalid title" }, 400);
  }

  if (
    type === "tv" &&
    (!/^(?:0|[1-9]\d{0,2})$/.test(season) ||
      !/^[1-9]\d{0,2}$/.test(episode))
  ) {
    return json(
      { error: "Invalid episode selection" },
      400
    );
  }

  let imdb = null;

  try {
    const ext = await tmdb(`/${type}/${id}/external_ids`);

    if (
      typeof ext.imdb_id === "string" &&
      /^tt\d+$/.test(ext.imdb_id)
    ) {
      imdb = ext.imdb_id;
    }
  } catch {
    // Continue with the TMDB ID if IMDb lookup fails.
  }

  const suffix =
    type === "tv"
      ? `:${Number(season)}:${Number(episode)}`
      : "";

  const ids = imdb
    ? [`${imdb}${suffix}`, `tmdb:${id}${suffix}`]
    : [`tmdb:${id}${suffix}`];

  const addonType = type === "tv" ? "series" : "movie";

  const manifestRequests = ids.flatMap((videoId) =>
    manifests.map(({ url, provider }) =>
      requestStreams(
        url,
        provider,
        addonType,
        videoId
      )
    )
  );

  // New provider is movie-only, and restricted to this existing Apple endpoint.
  // Run in parallel; a provider failure cannot remove the established sources.
  const [manifestGroups, plavio] = await Promise.all([
    Promise.all(manifestRequests),
    type === "movie" ? resolvePlavioHls(ids, {
      log: info => console.info("[Apple Streams] Plavio test:", info),
    }).catch(() => ({ streams: [], state: "unavailable" })) : Promise.resolve(null),
  ]);

  const streams = manifestGroups.flat();

  const seen = new Set();

  const unique = streams
    .filter((stream) => {
      if (seen.has(stream.url)) return false;
      seen.add(stream.url);
      return true;
    })
    .sort((a, b) => {
      const providerOrder = {
        PenguPlay: 0,
        DesiFlix: 1,
      };

      const providerDifference =
        (providerOrder[a.provider] ?? 9) -
        (providerOrder[b.provider] ?? 9);

      if (providerDifference !== 0) {
        return providerDifference;
      }

      return (
        (a.format === "HLS" ? 0 : 1) -
        (b.format === "HLS" ? 0 : 1)
      );
    })
    .slice(0, 40);

  let penguPlayNumber = 0;

  const existingStreams = unique.map((stream, index) => {
      const number = String(index + 1).padStart(2, "0");

      const label =
        stream.provider === "PenguPlay"
          ? `Watch ${++penguPlayNumber}`
          : `DesiFlix ${stream.format} ${number}`;

      return {
        url: stream.url,
        quality: stream.quality,
        format: stream.format,
        provider: stream.provider,
        label,
      };
    });
  const experiment = plavio ? appendPlavioHls(existingStreams, plavio, penguPlayNumber + 1) : null;
  const combined = [...existingStreams, ...(experiment?.streams || [])];

  return json({
    streams: combined,
    ...(experiment ? { hlsTest: experiment.hlsTest } : {}),
    note: combined.length
      ? null
      : "No recognizable direct HLS/MP4 streams were returned by the configured sources.",
  });
}
