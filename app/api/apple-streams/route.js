
import { NextResponse } from "next/server";
import { tmdb } from "../../../lib/tmdb";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

const NETMIRROR = "https://net79.cc";

const NETMIRROR_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 Chrome/157.0.0.0 Mobile Safari/537.36",
  Referer: `${NETMIRROR}/`,
  Accept: "application/json, text/plain, */*",
};

const json = (data, status = 200) =>
  NextResponse.json(data, { status, headers: HEADERS });

// --------------------------------------------------
// APPLE MANIFESTS: APPLE PENGUPLAY + DESIFLIX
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
// NETMIRROR / SORYN
// --------------------------------------------------

const LANGS = {
  arabic: "Arabic",
  bangla: "Bengali",
  bengali: "Bengali",
  chinese: "Chinese",
  english: "English",
  french: "French",
  german: "German",
  gujarati: "Gujarati",
  hindi: "Hindi",
  indonesian: "Indonesian",
  italian: "Italian",
  japanese: "Japanese",
  kannada: "Kannada",
  korean: "Korean",
  malayalam: "Malayalam",
  marathi: "Marathi",
  portuguese: "Portuguese",
  punjabi: "Punjabi",
  russian: "Russian",
  spanish: "Spanish",
  tamil: "Tamil",
  telugu: "Telugu",
  thai: "Thai",
  turkish: "Turkish",
  urdu: "Urdu",
  vietnamese: "Vietnamese",
};

const list = (value) =>
  Array.isArray(value) ? value : [];

const isObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value);

// --------------------------------------------------
// NETMIRROR REQUEST + RESPONSE DIAGNOSTICS
// --------------------------------------------------

async function netmirrorJson(url) {
  const endpoint = new URL(url).pathname;

  try {
    const response = await fetch(url, {
      method: "GET",
      headers: NETMIRROR_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });

    console.log("[NetMirror] HTTP diagnostic:", {
      endpoint,
      status: response.status,
      ok: response.ok,
      contentType: response.headers.get("content-type"),
    });

    if (!response.ok) {
      const errorBody = (await response.text()).slice(0, 300);

      console.error("[NetMirror] HTTP response:", {
        endpoint,
        bodyPreview: errorBody.replace(
          /https?:\/\/\S+/g,
          "[URL hidden]"
        ),
      });

      return null;
    }

    const body = (await response.text()).trim();

    if (!body || body.length > 1_000_000 || body.startsWith("<")) {
      console.error("[NetMirror] Invalid response body:", {
        endpoint,
        empty: !body,
        html: body.startsWith("<"),
        length: body.length,
      });

      return null;
    }

    const parsed = JSON.parse(body);

    console.log("[NetMirror] Response diagnostic:", {
      endpoint,
      keys: isObject(parsed) ? Object.keys(parsed) : [],
      ok: parsed?.ok,
      noSource: parsed?.noSource,
      error: parsed?.error,
      title: parsed?.title,
      year: parsed?.year,
      type: parsed?.type,
      mode: parsed?.mode,
      streamsCount: Array.isArray(parsed?.streams)
        ? parsed.streams.length
        : null,
      variantsCount: Array.isArray(parsed?.variants)
        ? parsed.variants.length
        : null,
      captionsCount: Array.isArray(parsed?.captions)
        ? parsed.captions.length
        : null,
      hasMp4: Boolean(parsed?.mp4),
    });

    return parsed;
  } catch (error) {
    console.error("[NetMirror] Request failed:", {
      endpoint,
      name: error?.name,
      message: error?.message,
    });

    return null;
  }
}

function netmirrorTier(height) {
  const pixels =
    Number.parseInt(String(height).replace(/[^\d]/g, ""), 10) || 0;

  if (pixels >= 2160) return 2160;
  if (pixels >= 1080) return 1080;
  if (pixels >= 720) return 720;

  return 0;
}

function netmirrorFileSize(bytes) {
  const value = Number(bytes);

  if (!Number.isFinite(value) || value <= 0) return "";

  const gigabytes = value / 1024 ** 3;

  return gigabytes >= 1
    ? `${gigabytes.toFixed(2).replace(/\.?0+$/, "")} GB`
    : `${Math.round(value / 1024 ** 2)} MB`;
}

function selectDubVariants(payload) {
  const preferred = [
    "Hindi",
    "Bengali",
    "Tamil",
    "Telugu",
    "Malayalam",
    "Kannada",
    "Urdu",
    "Punjabi",
    "Gujarati",
    "Marathi",
  ];

  const rank = (language) => {
    const index = preferred.indexOf(language);
    return index < 0 ? preferred.length : index;
  };

  return list(payload?.variants)
    .filter(
      (variant) =>
        isObject(variant) && variant.isOriginal !== true
    )
    .map((variant) => {
      const rawLanguage = String(
        variant.language || variant.lang || ""
      ).trim();

      const languageName =
        rawLanguage.match(/^(.*)\s+dub$/i)?.[1] ||
        rawLanguage;

      const language = languageName
        .split(/[\s+,&/|.:;_()[\]{}-]+/)
        .map((token) => LANGS[token.toLowerCase()])
        .find(Boolean);

      return {
        subjectId: String(variant.dubSubjectId || ""),
        detailPath: String(variant.detailPath || ""),
        language,
      };
    })
    .filter(
      (variant) =>
        variant.subjectId &&
        variant.detailPath &&
        variant.language
    )
    .sort(
      (left, right) =>
        rank(left.language) - rank(right.language)
    )
    .filter(
      (variant, index, all) =>
        all.findIndex(
          (other) => other.subjectId === variant.subjectId
        ) === index
    )
    .slice(0, 4);
}

function extractNetmirrorStreams(payload, language) {
  if (!payload || payload.ok !== true) return [];

  const entries = list(payload.streams)
    .filter(isObject)
    .map((entry) => ({
      url: entry.url,
      height: entry.resolution,
      size: entry.size,
    }));

  if (!entries.length && payload.mp4) {
    entries.push({
      url: payload.mp4,
      height: payload.resolution,
      size: 0,
    });
  }

  return entries
    .map((entry) => {
      const url = String(entry.url || "");

      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        return null;
      }

      if (parsed.protocol !== "https:") return null;

      const tier = netmirrorTier(entry.height);
      const format = formatOf(url);

      if (!tier || !format) return null;

      return {
        url,
        tier,
        language: language || "Original",
        size: netmirrorFileSize(entry.size),
        format,
      };
    })
    .filter(Boolean);
}

function extractNetmirrorSubtitles(payload) {
  return list(payload?.captions)
    .filter(
      (caption) =>
        isObject(caption) && caption.url
    )
    .map((caption) => {
      const path = String(caption.url);
      const language = String(
        caption.lang || caption.name || "Unknown"
      );

      let url;

      try {
        url = new URL(path, `${NETMIRROR}/`).toString();

        if (
          !url.startsWith("https://") ||
          new URL(url).hostname !== new URL(NETMIRROR).hostname
        ) {
          return null;
        }
      } catch {
        return null;
      }

      return {
        url,
        language,
        name: String(caption.name || language),
      };
    })
    .filter(Boolean)
    .slice(0, 40);
}

function mergeNetmirrorGroups(groups) {
  const streamsByUrl = new Map();

  groups.flat().forEach((stream) => {
    const key = stream.url.split("?")[0];
    const existing = streamsByUrl.get(key);

    if (
      !existing ||
      (existing.language === "Original" &&
        stream.language !== "Original")
    ) {
      streamsByUrl.set(key, stream);
    }
  });

  return [...streamsByUrl.values()];
}

function returnNetmirrorStream(stream, subtitles) {
  return {
    url: stream.url,
    quality: `${stream.tier}P`,
    format: stream.format,
    provider: "NetMirror",
    label: `NetMirror ${stream.language} ${stream.tier}P`,
    language: stream.language,
    subtitles,
  };
}

async function requestNetmirror(tmdbId, mediaType, season, episode) {
  try {
    const contentId = String(tmdbId);

    if (!/^\d+$/.test(contentId)) return [];

    const isTvShow = mediaType === "tv";

    if (
      isTvShow &&
      (!Number.isInteger(Number(season)) ||
        !Number.isInteger(Number(episode)) ||
        Number(season) < 0 ||
        Number(episode) < 1)
    ) {
      return [];
    }

    const type = isTvShow ? "tv" : "movie";

    const query = isTvShow
      ? `se=${Number(season)}&ep=${Number(episode)}`
      : "";

    const embedUrl =
      `${NETMIRROR}/api/embed-tmdb/${contentId}` +
      `?type=${type}${query ? `&${query}` : ""}`;

    const variantsUrl =
      `${NETMIRROR}/api/variants-tmdb/${type}/${contentId}` +
      `${query ? `?${query}` : ""}`;

    let embed = null;
    let variants = null;

    for (let attempt = 0; attempt < 3 && !embed; attempt += 1) {
      console.log("[NetMirror] Fetch attempt:", {
        tmdbId: contentId,
        attempt: attempt + 1,
      });

      [embed, variants] = await Promise.all([
        netmirrorJson(embedUrl),
        netmirrorJson(variantsUrl),
      ]);
    }

    if (!embed) {
      console.log("[NetMirror] No embed response:", contentId);
      return [];
    }

    const dubVariants = selectDubVariants(variants);

    console.log("[NetMirror] Dub variants diagnostic:", {
      count: dubVariants.length,
      languages: dubVariants.map((variant) => variant.language),
    });

    const dubGroups = await Promise.all(
      dubVariants.map(async (variant) => {
        const dubUrl =
          `${embedUrl}&dub=${encodeURIComponent(variant.subjectId)}` +
          `&dubdp=${encodeURIComponent(variant.detailPath)}`;

        const payload = await netmirrorJson(dubUrl);

        return extractNetmirrorStreams(
          payload,
          variant.language
        );
      })
    );

    const subtitles = extractNetmirrorSubtitles(embed);

    const streams = mergeNetmirrorGroups([
      extractNetmirrorStreams(embed, "Original"),
      ...dubGroups,
    ]);

    console.log("[NetMirror] Diagnostic:", {
      tmdbId: contentId,
      type,
      season: isTvShow ? season : undefined,
      episode: isTvShow ? episode : undefined,
      streams: streams.length,
      subtitles: subtitles.length,
    });

    return streams.map((stream) =>
      returnNetmirrorStream(stream, subtitles)
    );
  } catch (error) {
    console.error("[NetMirror] Extraction failed:", {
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
    // NetMirror can still use the numeric TMDB ID.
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

  const [manifestGroups, netmirrorStreams] = await Promise.all([
    Promise.all(manifestRequests),
    requestNetmirror(
      id,
      type,
      Number(season),
      Number(episode)
    ),
  ]);

  const streams = [
    ...manifestGroups.flat(),
    ...netmirrorStreams,
  ];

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
        NetMirror: 1,
        DesiFlix: 2,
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

  return json({
    streams: unique.map((stream, index) => {
      const number = String(index + 1).padStart(2, "0");

      const label =
        stream.provider === "PenguPlay"
          ? `PenguPlay ${number}`
          : stream.provider === "NetMirror"
            ? `NetMirror ${stream.quality} ${stream.language || ""}`.trim()
            : `DesiFlix ${stream.format} ${number}`;

      return {
        url: stream.url,
        quality: stream.quality,
        format: stream.format,
        provider: stream.provider,
        label,
        ...(stream.language
          ? { language: stream.language }
          : {}),
        ...(stream.subtitles?.length
          ? { subtitles: stream.subtitles }
          : {}),
      };
    }),

    note: unique.length
      ? null
      : "No recognizable direct HLS/MP4 streams were returned by the configured sources.",
  });
}
