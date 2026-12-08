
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
// APPLE STREAMS API
// --------------------------------------------------

export async function GET(request) {
  if (process.env.ENABLE_TEST_STREAM === "false") {
    return json(
      { error: "Apple streaming is unavailable" },
      404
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
    // Continue with the TMDB ID if IMDb lookup fails.
  }

  // Plavio only on this dedicated Apple route. All other providers remain
  // unchanged on their existing endpoints.
  const suffix = type === "tv" ? `:${Number(season)}:${Number(episode)}` : "";
  const ids = imdb ? [`${imdb}${suffix}`, `tmdb:${id}${suffix}`] : [`tmdb:${id}${suffix}`];
  const plavio = await resolvePlavioHls(ids, {
    mediaType: type === "tv" ? "series" : "movie",
    log: info => console.info("[Apple Streams] Plavio test:", info),
  }).catch(() => ({ streams: [], state: "unavailable" }));
  const experiment = appendPlavioHls([], plavio, 1);
  const combined = experiment.streams;

  return json({
    streams: combined,
    ...(experiment ? { hlsTest: experiment.hlsTest } : {}),
    note: combined.length
      ? null
      : "No recognizable direct HLS/MP4 streams were returned by the configured sources.",
  });
}
