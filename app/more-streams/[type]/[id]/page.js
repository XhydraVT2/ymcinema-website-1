import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { tmdb, IMG } from "../../../../lib/tmdb";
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
  return (
    <main className="test-stream-page">
      {details.backdrop_path && <div className="test-stream-backdrop"><Image alt="" src={`${IMG}/w1280${details.backdrop_path}`} fill sizes="100vw" priority /></div>}
      <div className="test-stream-inner">
        <nav className="test-stream-top"><Link href={`/${type}/${id}`} className="test-stream-back">← Back to details</Link><span>YMCINEMA <b>· MORE STREAMS</b></span></nav>
        <header className="test-stream-header">
          <div className="test-stream-eyebrow">STREAMING OPTIONS</div>
          <h1>{details.title || details.name || "Title"}</h1>
          <p>Choose another way to watch.</p>
          <Link
            href={`/apple-streams/${type}/${id}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 10, marginTop: 18, padding: "13px 18px", border: "1px solid rgba(255,114,148,.55)", borderRadius: 15, color: "#fff", fontWeight: 750, background: "linear-gradient(120deg,rgba(225,22,73,.27),rgba(24,26,40,.96))", textDecoration: "none", boxShadow: "0 8px 28px rgba(0,0,0,.18)" }}
          >
            <span aria-hidden="true" style={{fontSize:20}}>📱</span>
            Safari / iPhone / iPad
            <span aria-hidden="true" style={{opacity:.75}}>↗</span>
          </Link>
          <p style={{fontSize:12, opacity:.72, marginTop:8}}>Dedicated HLS / MP4 streaming options</p>
        </header>
        <TestStreamPlayer id={id} type={type} seasons={seasons} initialSeasonNumber={typeof query.season === "string" ? query.season : null} initialEpisodeNumber={typeof query.episode === "string" ? query.episode : null}/>
      </div>
    </main>
  );
}
