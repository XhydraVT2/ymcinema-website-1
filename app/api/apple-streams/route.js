
import { NextResponse } from "next/server";
import { tmdb } from "../../../lib/tmdb";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

const json = (data, status = 200) =>
  NextResponse.json(data, { status, headers: HEADERS });

const CNCVERSE_MANIFEST =
  "https://cncverse.dpdns.org/u/p_jvnbfxqzqi3vsi/manifest.json";

function configuredManifests() {
  const candidates = [
    {
      value: process.env.STREMIO_APPLE_MANIFEST,
      provider: "Apple",
    },
    {
      value: process.env.STREMIO_EXTRA_MANIFEST,
      provider: "DesiFlix",
    },
    {
      value: CNCVERSE_MANIFEST,
      provider: "CNCVerse",
    },
  ];

  return candidates.flatMap(({ value, provider }) => {
    if (!value) return [];

    try {
      const url = new URL(value.trim());

      const allowedHost =
        provider === "CNCVerse"
          ? url.hostname === "cncverse.dpdns.org"
          : provider === "Apple"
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
        console.error(
          "[Apple Streams] Invalid manifest configuration:",
          provider
        );
        return [];
      }

      return [{ url, provider }];
    } catch {
      console.error(
        "[Apple Streams] Could not parse manifest:",
        provider
      );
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

function formatOf(url, hint) {
  let path;

  try {
    const parsed = new URL(url);
    path =
      `${parsed.pathname} ${parsed.searchParams.get("format") || ""}`
        .toLowerCase();
  } catch {
    return null;
  }

  if (
    /\.m3u8(?:$|[/?#\s])/i.test(path) ||
    /(?:^|[&\s])(?:hls|m3u8)(?:$|[&\s])/i.test(path)
  ) {
    return "HLS";
  }

  if (
    /\.(?:mp4|m4v)(?:$|[/?#\s])/i.test(path) ||
    /(?:^|[&\s])(?:mp4|m4v)(?:$|[&\s])/i.test(path)
  ) {
    return "MP4";
  }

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
    parsed.password ||
    parsed.hostname.length > 250 ||
    /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?)$/i.test(
      parsed.hostname
    )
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
      console.error(
        "[Apple Streams]",
        provider,
        "HTTP error:",
        resp.status
      );

      return [];
    }

    const raw = await resp.text();

    if (raw.length > 1_000_000) {
      console.error(
        "[Apple Streams]",
        provider,
        "Response too large"
      );

      return [];
    }

    const payload = JSON.parse(raw);

    const received = Array.isArray(payload.streams)
      ? payload.streams.slice(0, 80)
      : [];

    const accepted = received
      .map((s) => usableStream(s, provider))
      .filter(Boolean);

    console.log("[Apple Streams] Diagnostic:", {
      provider,
      mediaType,
      mediaId,
      received: received.length,
      accepted: accepted.length,
      formats: received.map((s) => ({
        name: String(s?.name || "").slice(0, 100),
        title: String(s?.title || "").slice(0, 150),
        detectedFormat: s?.url
          ? formatOf(
              s.url,
              [s.name, s.title, s.description]
                .filter(Boolean)
                .join(" ")
            )
          : "NO_DIRECT_URL",
        hasProxyHeaders: Boolean(
          s?.behaviorHints?.proxyHeaders
        ),
        notWebReady: Boolean(
          s?.behaviorHints?.notWebReady
        ),
      })),
    });

    return accepted;
  } catch (error) {
    console.error(
      "[Apple Streams] Request failed:",
      provider,
      error?.name,
      error?.message
    );

    return [];
  }
}

export async function GET(request) {
  if (process.env.ENABLE_TEST_STREAM === "false") {
    return json(
      { error: "Apple streaming is unavailable" },
      404
    );
  }

  const manifests = configuredManifests();

  if (!manifests.length) {
    return json(
      {
        error:
          "Apple streaming is not configured. Contact the administrator.",
      },
      503
    );
  }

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
    // Continue with TMDB ID.
  }

  const suffix =
    type === "tv"
      ? `:${Number(season)}:${Number(episode)}`
      : "";

  const ids = imdb
    ? [`${imdb}${suffix}`, `tmdb:${id}${suffix}`]
    : [`tmdb:${id}${suffix}`];

  const addonType = type === "tv" ? "series" : "movie";

  // Query every configured provider with every available ID.
  // This prevents one provider's IMDb result from hiding
  // another provider's TMDB result.
  const requests = ids.flatMap((videoId) =>
    manifests.map(({ url, provider }) =>
      requestStreams(
        url,
        provider,
        addonType,
        videoId
      )
    )
  );

  const groups = await Promise.all(requests);
  const streams = groups.flat();

  const seen = new Set();

  const unique = streams
    .filter((s) => {
      if (seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    })
    .sort(
      (a, b) =>
        (a.format === "HLS" ? 0 : 1) -
        (b.format === "HLS" ? 0 : 1)
    )
    .slice(0, 40);

  return json({
    streams: unique.map((s, i) => {
      const number = String(i + 1).padStart(2, "0");

      const label =
        s.provider === "Apple"
          ? `Apple Watch ${number}`
          : `${s.provider} ${s.format} ${number}`;

      return {
        url: s.url,
        quality: s.quality,
        format: s.format,
        provider: s.provider,
        label,
      };
    }),

    note: unique.length
      ? null
      : "The configured manifests returned no recognizable direct HLS/MP4 streams for this selection.",
  });
}
