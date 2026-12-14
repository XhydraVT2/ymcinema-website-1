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
  const seasons = type === "tv" ? (details.seasons || [])
    .filter(s => Number.isInteger(s.season_number) && s.season_number >= 0 && s.episode_count > 0)
    .map(s => ({ number: s.season_number, name: s.name || `Season ${s.season_number}`, count: s.episode_count })) : [];

  // The experiment must never prevent ordinary viewing if the admin lookup fails.
  const adminIdentity = process.env.YM_CAST_ADMIN_TEST === "false" ? null : await getYmAdmin().catch(() => null);
  const showCast = castingPreviewEnabled(process.env, adminIdentity);

  return (
    <main className="test-stream-page">
      {details.backdrop_path && <div className="test-stream-backdrop"><Image alt="" src={`${IMG}/w1280${details.backdrop_path}`} fill sizes="100vw" priority /></div>}
      <div className="test-stream-inner">
        <nav className="test-stream-top">
          <Link href={`/more-streams/${type}/${id}`} className="test-stream-back">← Back to More Streams</Link>
          <span>YMCINEMA <b>· APPLE STREAMS</b></span>
        </nav>
        <header className="test-stream-header">
          <div className="test-stream-eyebrow">SAFARI · IPHONE · IPAD</div>
          <h1>{details.title || details.name || "Title"}</h1>
          <p>Dedicated HLS / MP4 Watch options for Safari, iPhone, and iPad. Your original More Streams sources remain separate.</p>
        </header>
        <TestStreamPlayer id={id} type={type} seasons={seasons} initialSeasonNumber={typeof query.season === "string" ? query.season : null} initialEpisodeNumber={typeof query.episode === "string" ? query.episode : null} sourceEndpoint="/api/apple-streams" castingPreview={showCast} />
        <p className="test-stream-help" style={{marginTop:16}}>
          For the best playback experience, try an HLS option first. Availability depends on the source and device.
        </p>
      </div>
    </main>
  );
}
