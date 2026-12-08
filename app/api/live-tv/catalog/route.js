import { NextResponse } from "next/server";
import { manifestUrl, loadCatalog } from "../../../../lib/live-tv.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const json = (data, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });

// The existing middleware verifies active membership and registered device for this route.
export async function GET() {
  if (process.env.YM_PRIVATE_ACCESS_ENABLED !== "true") return json({ error: "Live TV requires private access." }, 403);
  const manifest = manifestUrl();
  if (!manifest) return json({ error: "Live TV is not configured yet." }, 503);
  try { return json(await loadCatalog(manifest)); }
  catch {
    console.warn("[Live TV / HighFly] Catalog unavailable");
    return json({ error: "Live TV listings are temporarily unavailable. Please try again." }, 502);
  }
}
