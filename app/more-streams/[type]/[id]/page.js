import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { tmdb, IMG } from "../../../../lib/tmdb";
import { getYmAdmin } from "../../../../lib/ym-auth/admin";
import { castingPreviewEnabled } from "../../../../lib/casting-preview.mjs";
import TestStreamPlayer from "../../../../components/TestStreamPlayer";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }) {
  const { type, id } = await params;
  const query = await searchParams || {};
  if (process.env.ENABLE_TEST_STREAM === "false" || !["movie", "tv"].includes(type) || !/^[1-9]\d{0,8}$/.test(id)) notFound();
  let details;
  try { details = await tmdb(`/${type}/${id}`); } catch { notFound(); }
  // Series selections use actual TMDB season episode counts, not a guessed fixed range.
  const seasons = type === "tv" ? (details.seasons || [])
    .filter(s => Number.isInteger(s.season_number) && s.season_number >= 0 && s.episode_count > 0)
    .map(s => ({ number: s.season_number, name: s.name || `Season ${s.season_number}`, count: s.episode_count })) : [];
  const admin = process.env.YM_CAST_ADMIN_TEST === "false" ? null : await getYmAdmin().catch(() => null);
  return (
    <main className="test-stream-page">
      {details.backdrop_path && <div className="test-stream-backdrop"><Image alt="" src={`${IMG}/w1280${details.backdrop_path}`} fill sizes="100vw" priority /></div>}
      <div className="test-stream-inner">
        <nav className="test-stream-top"><Link href={`/${type}/${id}`} className="test-stream-back">← Back to details</Link><span>YMCINEMA <b>· MORE STREAMS</b></span></nav>
        <header className="test-stream-header">
          <div className="test-stream-eyebrow">STREAMING OPTIONS</div>
          <h1>{details.title || details.name || "Title"}</h1>
          <p>Smart Play automatically selects the best available stream.</p>
          <Link className="btn glass test-stream-detail-button" href={`/apple-streams/${type}/${id}${type === "tv" && typeof query.season === "string" && typeof query.episode === "string" ? "?" + new URLSearchParams({season:query.season,episode:query.episode}).toString() : ""}`}>Safari / iPhone / iPad ↗</Link>
        </header>
        <TestStreamPlayer id={id} type={type} seasons={seasons}
          sourceEndpoint="/api/more-streams" hdhubTrial trialProvider="hdhub" trialProviderLabel="More Streams"
          fallbackEnabled={false} qualityFirst preferHdHub
          castingPreview={castingPreviewEnabled(process.env,admin)}
          safariMkvTrial={process.env.YM_SAFARI_MKV_TRIAL_ENABLED === "true"} initialSeasonNumber={typeof query.season === "string" ? query.season : null} initialEpisodeNumber={typeof query.episode === "string" ? query.episode : null}/>
      </div>
    </main>
  );
}
