import { NextResponse } from "next/server";
import { hdHubTrialEnabled, validMediaSelection, resolveHdHubStreams } from "../../../lib/hdhub-trial.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data, status=200) => NextResponse.json(data, {status, headers:{
  "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow"
}});

export async function GET(request) {
  if (!hdHubTrialEnabled()) return json({error:"HDHub trial is disabled."},404);
  const p = new URL(request.url).searchParams;
  const type = p.get("type") || "movie", id = p.get("id") || "";
  const season = p.get("season") || "1", episode = p.get("episode") || "1";
  if (!validMediaSelection({type,id,season,episode})) return json({error:"Invalid title or episode."},400);
  const suffix = type === "tv" ? ":"+Number(season)+":"+Number(episode) : "";
  // Start the TMDB-ID request immediately, while looking up the IMDb ID.
  // Both branches run in parallel, so a slow metadata lookup doesn't delay the first request.
  const common = {manifest:process.env.STREMIO_HDHUB_MANIFEST, mediaType:type === "tv" ? "series" : "movie"};
  const direct = resolveHdHubStreams({...common, ids:["tmdb:"+id+suffix]});
  const imdb = (async () => {
    try {
      if (!process.env.TMDB_TOKEN) return null;
      const response = await fetch("https://api.themoviedb.org/3/"+type+"/"+id+"/external_ids", {
        headers:{Authorization:"Bearer "+process.env.TMDB_TOKEN, Accept:"application/json"},
        signal:AbortSignal.timeout(2000), next:{revalidate:3600}, redirect:"error"
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (!/^tt\d{1,12}$/.test(data?.imdb_id || "")) return null;
      return resolveHdHubStreams({...common,ids:[data.imdb_id+suffix]});
    } catch {return null;}
  })();
  const [tmdb, external] = await Promise.all([direct, imdb]);
  const unique = new Map();
  for (const item of [...(external?.streams || []), ...tmdb.streams]) if (!unique.has(item.url)) unique.set(item.url,item);
  const streams = [...unique.values()].slice(0,60).map((item,i) => ({...item,label:"Watch "+String(i+1).padStart(2,"0")}));
  if (!streams.length && tmdb.unavailable && (!external || external.unavailable)) return json({error:"HDHub is temporarily unavailable. Try More Streams or Apple Streams."},503);
  return json({streams, note:streams.length ? null : "HDHub returned no usable direct streams."});
}
