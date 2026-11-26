import Link from "next/link";
import { tmdb } from "../../../../lib/tmdb";
import { Grid } from "../../../../components/Cards";

const NAMES = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 27: "Horror",
  10749: "Romance", 878: "Science Fiction", 53: "Thriller", 10759: "Action & Adventure",
  10765: "Sci-Fi & Fantasy", 9648: "Mystery",
};
const SECTIONS = {
  bollywood: { title: "Bollywood movies", href: "/bollywood", lang: "hi", type: "movie" },
  hollywood: { title: "Hollywood movies", href: "/hollywood", lang: "en", type: "movie" },
  series: { title: "Hindi series", href: "/series", lang: "hi", type: "tv" },
  "tv-shows": { title: "TV shows", href: "/tv-shows", lang: null, type: "tv" },
};

export default async function GenrePage({ params, searchParams }) {
  const { type, id } = await params;
  const sp = (await searchParams) || {};
  const section = typeof sp.section === "string" ? sp.section : "";
  const config = SECTIONS[section] || { title: type === "tv" ? "Hindi TV shows" : "Bollywood movies", href: "/", lang: "hi", type };
  if (!["movie", "tv"].includes(type) || !/^\d+$/.test(id) || !NAMES[id] || config.type !== type) {
    return <main className="wrap genre-page"><h1>Genre not found</h1></main>;
  }
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.page || "1", 10) || 1));
  let data = null;
  try {
    const filters = {
      with_genres: id,
      sort_by: "popularity.desc",
      page: String(page),
      ...(config.lang ? { with_original_language: config.lang } : {}),
      ...(section === "hollywood" || (type === "movie" && !section) || section === "bollywood" ? { region: section === "hollywood" ? "US" : "IN" } : {}),
    };
    data = await tmdb(`/discover/${type}`, filters);
  } catch (err) {
    console.error("Genre listing unavailable:", err);
  }
  const total = Math.min(500, data?.total_pages || 1);
  const base = `/genre/${type}/${id}`;
  const link = (n) => `${base}?${new URLSearchParams({ ...(section ? { section } : {}), page: String(n) }).toString()}`;
  return (
    <main className="wrap genre-page">
      <Link className="pill-link glass" href={`${config.href}#genres`}>← Back to genres</Link>
      <p className="eyebrow">Explore {config.title}</p>
      <h1>{NAMES[id]}</h1>
      {!data ? (
        <p>Titles are unavailable right now. Please try again later.</p>
      ) : data.results?.length ? (
        <Grid items={data.results} type={type} />
      ) : (
        <p>No titles found for this genre.</p>
      )}
      {data && total > 1 && (
        <nav className="pager" aria-label="Genre results pages">
          {page > 1 && <Link className="glass" href={link(page - 1)}>← Previous</Link>}
          <span>Page {page} of {total}</span>
          {page < total && <Link className="glass" href={link(page + 1)}>Next →</Link>}
        </nav>
      )}
    </main>
  );
}
