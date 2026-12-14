import { NextResponse } from "next/server";
import { hdHubTrialEnabled, resolveTrialProvider, validMediaSelection, resolveHdHubStreams } from "../../../lib/hdhub-trial.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data, status=200) => NextResponse.json(data, {status, headers:{
  "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow"
}});

async function imdbIdFor(type,id) {
  try {
    if (!process.env.TMDB_TOKEN) return null;
    const response = await fetch("https://api.themoviedb.org/3/"+type+"/"+id+"/external_ids", {
      headers:{Authorization:"Bearer "+process.env.TMDB_TOKEN, Accept:"application/json"},
      signal:AbortSignal.timeout(2000), next:{revalidate:3600}, redirect:"error"
    });
    if (!response.ok) return null;
    const data = await response.json();
    return /^tt\d{1,12}$/.test(data?.imdb_id || "") ? data.imdb_id : null;
  } catch {return null;}
}

export async function GET(request) {
  if (!hdHubTrialEnabled()) return json({error:"HDHub trial is disabled."},404);
  const p = new URL(request.url).searchParams;
  const provider = resolveTrialProvider(p.get("provider") || "hdhub");
  if (!provider) return json({error:"This trial provider is disabled or unavailable."},404);
  const type = p.get("type") || "movie", id = p.get("id") || "";
  const season = p.get("season") || "1", episode = p.get("episode") || "1";
  if (!validMediaSelection({type,id,season,episode})) return json({error:"Invalid title or episode."},400);
  const suffix = type === "tv" ? ":"+Number(season)+":"+Number(episode) : "";
  const mediaType = type === "tv" ? "series" : "movie";
  const combinedApple = provider.id === "apple-auto";
  const sources = combinedApple ? provider.sources : [provider];

  // One external-ID lookup. Each configured addon starts the TMDB branch
  // immediately and only queries the IMDb branch when the ID is available.
  const imdb = imdbIdFor(type,id);
  const groups = await Promise.all(sources.map(async source => {
    const common = {manifest:source.manifest,mediaType,compatibleOnly:combinedApple};
    const direct = resolveHdHubStreams({...common,ids:["tmdb:"+id+suffix]});
    const external = imdb.then(imdbId=>imdbId ? resolveHdHubStreams({...common,ids:[imdbId+suffix]}) : null);
    const [tmdb,externalResult] = await Promise.all([direct,external]);
    const unique = new Map();
    for (const item of [...(externalResult?.streams || []), ...tmdb.streams]) if (!unique.has(item.url)) {
      unique.set(item.url,combinedApple ? {...item,provider:source.label} : item);
    }
    return {streams:[...unique.values()],unavailable:tmdb.unavailable && (!externalResult || externalResult.unavailable)};
  }));
  const unique = new Map();
  if (combinedApple) {
    // Round-robin merge so one large provider cannot crowd out every other
    // source. Client Smart Play still ranks the returned candidates by quality.
    const longest = Math.max(0,...groups.map(group=>group.streams.length));
    for (let i=0;i<longest && unique.size<60;i++) {
      for (const group of groups) {
        const item = group.streams[i];
        if (item && !unique.has(item.url)) unique.set(item.url,item);
        if (unique.size>=60) break;
      }
    }
  } else {
    for (const item of groups[0]?.streams || []) if (!unique.has(item.url)) unique.set(item.url,item);
  }
  const streams = [...unique.values()].slice(0,60).map((item,i)=>({
    ...item,label:"Watch "+String(i+1).padStart(2,"0")+(combinedApple && item.provider ? " · "+item.provider : "")
  }));
  if (!streams.length && groups.every(group=>group.unavailable)) return json({error:provider.label+" is temporarily unavailable. Try another provider."},503);
  return json({streams,note:streams.length ? null : combinedApple
    ? "No recognized Apple-compatible HLS/MP4 streams were returned."
    : provider.label+" returned no usable direct streams."});
}
