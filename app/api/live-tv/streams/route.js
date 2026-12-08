import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getYmIdentity } from "../../../../lib/ym-auth/admin";
import { manifestUrl, loadStreams } from "../../../../lib/live-tv.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (data, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });

export async function POST(req) {
  if (process.env.YM_PRIVATE_ACCESS_ENABLED !== "true") return json({ error: "Live TV requires private access." }, 403);
  if (req.headers.get("origin") && req.headers.get("origin") !== new URL(req.url).origin) return json({ error: "Origin denied." }, 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.id !== "string" || !body.id || body.id.length > 1000 || /[\u0000-\u001f\u007f]/.test(body.id) ||
      typeof body.sessionToken !== "string" || !/^[a-f0-9]{64}$/.test(body.sessionToken)) return json({ error: "Invalid viewing request." }, 400);
  const manifest = manifestUrl();
  if (!manifest) return json({ error: "Live TV is not configured yet." }, 503);
  try {
    const ctx = await getYmIdentity();
    const m = ctx.membership;
    if (!ctx.user || !m || m.status !== "active" || (m.expires_at && Date.parse(m.expires_at) <= Date.now())) return json({ error: "Active membership required." }, 403);
    const { data, error } = await ctx.admin.rpc("ym_stream_heartbeat", {
      p_user: ctx.user.id, p_hash: createHash("sha256").update(body.sessionToken).digest("hex")
    });
    if (error || !data?.ok) return json({ error: "Viewing session expired. Please reconnect." }, 403);
  } catch { return json({ error: "Unable to verify viewing access." }, 503); }
  try {
    const streams = await loadStreams(manifest, body.id, fetch, info => {
      // Provider identity and format are for internal diagnostics only. Never log raw URLs or source text.
      console.info("[Live TV / HighFly] Compatible source", info.format, "notWebReady:", info.notWebReady);
    });
    return json({ streams });
  } catch {
    console.warn("[Live TV / HighFly] Stream request failed");
    return json({ error: "Unable to retrieve streams. Please try again." }, 502);
  }
}
