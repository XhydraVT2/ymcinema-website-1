import { NextResponse } from "next/server";
import { GET as getHdHubStreams } from "../hdhub-streams/route";
import { GET as getExistingStreams } from "../test-stream/route";
import { GET as getAppleStreams } from "../apple-streams/route";
import { hdHubTrialEnabled, validMediaSelection } from "../../../lib/hdhub-trial.mjs";
import { plavioManifest } from "../../../lib/apple-plavio.mjs";
import { mergeMoreStreams, readStreamResponse } from "../../../lib/more-streams.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (data,status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});

export async function GET(request) {
  if (process.env.ENABLE_TEST_STREAM === "false") return json({error:"More Streams is unavailable."},404);
  const url = new URL(request.url);
  const p = url.searchParams;
  const type = p.get("type") || "movie", id = p.get("id") || "";
  const season = p.get("season") || "1", episode = p.get("episode") || "1";
  if (!validMediaSelection({type,id,season,episode})) return json({error:"Invalid title or episode."},400);
  // Force HDHub for the preferred group. Never accept a provider override here.
  url.search = new URLSearchParams({type,id,season,episode,provider:"hdhub"}).toString();
  const sourceRequest = new Request(url);
  const [hdhub, existing, apple] = await Promise.all([
    hdHubTrialEnabled() ? readStreamResponse(getHdHubStreams,sourceRequest) : [],
    readStreamResponse(getExistingStreams,sourceRequest),
    plavioManifest() ? readStreamResponse(getAppleStreams,sourceRequest) : [],
  ]);
  const streams = mergeMoreStreams(hdhub,existing,apple);
  return json({streams,note:streams.length ? null : "No streams are available for this selection."});
}
