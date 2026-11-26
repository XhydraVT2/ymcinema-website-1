import Hero from "./Hero";
import Genres from "./Genres";
import PlatformCarousel from "./PlatformCarousel";
import { Providers } from "./Providers";
import { Row, Top10 } from "./Cards";
import { getCategory, getHeroSlides } from "../lib/tmdb";
import { getProviders, getProviderTitles } from "../lib/providers";

const SECTIONS = {
  bollywood: {
    title: "Bollywood", subtitle: "The home of Hindi cinema", tagline: "Indian Cinema", type: "movie", language: "hi", providers: true,
    hero: "bollywood-trending", top: "bollywood-top-rated", topLabel: "Top 10 Bollywood Movies",
    before: [
      ["bollywood-latest", "Fresh arrivals", "Latest Bollywood"],
      ["bollywood-trending", "What's popular", "Trending Bollywood"],
      ["bollywood-popular", "Audience favourites", "Popular Bollywood Movies"],
    ],
    after: [
      ["bollywood-2020s", "New era", "Bollywood in the 2020s"],
      ["bollywood-2010s", "Modern classics", "Bollywood in the 2010s"],
      ["bollywood-classics", "The golden age", "Classic Bollywood"],
      ["bollywood-2000s", "Nostalgia", "Bollywood 2000–2014"],
      ["bollywood-upcoming", "On the horizon", "Upcoming Bollywood"],
    ],
  },
  hollywood: {
    title: "Hollywood", subtitle: "Big-screen stories from Hollywood", tagline: "International Cinema", type: "movie", language: "en", providers: false,
    hero: "hollywood-trending", top: "hollywood-top-english", topLabel: "Top 10 Hollywood Movies",
    before: [
      ["hollywood-latest", "Just released", "Latest Hollywood Movies"],
      ["hollywood-trending", "Popular right now", "Trending Hollywood"],
      ["hollywood-popular", "Fan favourites", "Popular Hollywood Movies"],
    ],
    after: [
      ["hollywood-action", "High adrenaline", "Hollywood Action"],
      ["hollywood-scifi", "Beyond imagination", "Sci-Fi & Fantasy Movies"],
      ["hollywood-2020s", "This decade", "Hollywood in the 2020s"],
      ["hollywood-classics", "All-time gems", "Hollywood Classics"],
      ["hollywood-upcoming", "Coming attractions", "Upcoming Hollywood"],
    ],
  },
  series: {
    title: "Series", subtitle: "Stories worth another episode", tagline: "Indian Series", type: "tv", language: "hi", providers: true,
    hero: "hindi-series-trending", top: "hindi-series-top", topLabel: "Top 10 Hindi Series",
    before: [
      ["hindi-series-latest", "Fresh stories", "Latest Hindi Series"],
      ["hindi-series-trending", "Binge-worthy", "Trending Hindi Series"],
      ["hindi-series", "Crowd favourites", "Popular Hindi Series"],
    ],
    after: [
      ["hindi-series-drama", "Powerful stories", "Drama Series"],
      ["hindi-series-crime", "Mysteries and thrillers", "Crime Series"],
      ["hindi-series-comedy", "Feel-good picks", "Comedy Series"],
      ["hindi-series-2020s", "Modern favourites", "Hindi Series of the 2020s"],
      ["hindi-series-classics", "Revisit the best", "Classic Hindi Shows"],
    ],
  },
  "tv-shows": {
    title: "TV Shows", subtitle: "Discover series from around the world", tagline: "Global Television", type: "tv", language: null, providers: false,
    hero: "tv-trending", top: "tv-top-rated", topLabel: "Top 10 TV Shows",
    before: [
      ["tv-trending", "Popular this week", "Trending TV Shows"],
      ["tv-latest", "Fresh premieres", "Latest TV Shows"],
      ["tv-popular", "Everyone's watching", "Popular TV Shows"],
    ],
    after: [
      ["tv-drama", "Powerful stories", "Drama TV Shows"],
      ["tv-crime", "Stay on the edge", "Crime TV Shows"],
      ["tv-comedy", "Something light", "Comedy TV Shows"],
      ["tv-scifi", "Other worlds", "Sci-Fi & Fantasy TV"],
      ["tv-2020s", "This decade", "TV Shows of the 2020s"],
      ["tv-classics", "All-time favourites", "Classic TV Shows"],
    ],
  },
};

export default async function SectionHome({ section, searchParams }) {
  const config = SECTIONS[section];
  if (!config) return null;
  const sp = (await searchParams) || {};
  const keys = [...new Set([config.top, ...config.before.map(([key]) => key), ...config.after.map(([key]) => key)])];
  const results = await Promise.allSettled(keys.map((key) => getCategory(key)));
  const byKey = Object.fromEntries(results.map((result, index) => {
    const key = keys[index];
    if (result.status === "rejected") console.error(`Catalog ${key} unavailable:`, result.reason);
    return [key, result.status === "fulfilled" ? result.value : null];
  }));

  // Use this section's own trending titles for its hero; do not pull Bollywood into Hollywood or TV.
  const trending = byKey[config.hero]?.results || [];
  let slides = [];
  try { slides = await getHeroSlides(trending, 8, config.type); }
  catch (err) { console.error(`${section} hero unavailable:`, err); }

  const providerType = sp.ptype === "tv" || sp.ptype === "movie" ? sp.ptype : config.type;
  let providers = [], selected = null, providerTitles = [];
  if (config.providers) {
    try {
      providers = await getProviders(providerType, 18);
      selected = providers.find((p) => String(p.provider_id) === String(sp.p)) || providers[0] || null;
      if (selected) providerTitles = (await getProviderTitles(selected.provider_id, providerType)).results || [];
    } catch (err) { console.error(`${section} streaming providers unavailable:`, err); }
  }
  const mkHref = (over = {}) => {
    const entries = { p: sp.p, ptype: sp.ptype, ...over };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(entries)) if (v) qs.set(k, v);
    return qs.toString() ? `/${section}?${qs}` : `/${section}`;
  };
  const row = ([key, eyebrow, title]) => (
    <Row key={key} eyebrow={eyebrow} title={title} href={`/browse/${key}`} items={byKey[key]?.results || []} type={byKey[key]?.type || config.type} />
  );
  const featured = byKey[config.hero]?.results || [];
  const genreMovies = config.type === "movie" ? featured : [];
  const genreShows = config.type === "tv" ? featured : [];

  return (
    <>
      <Hero slides={slides} tag={config.title} />
      <main className="wrap section-home">
        <div className="section-home-intro">
          <p className="eyebrow">YMCINEMA · {config.tagline}</p>
          <h1>{config.title}</h1>
          <p>{config.subtitle}</p>
        </div>
        {config.before.map(row)}
        {config.providers && <Providers providers={providers} selected={selected} ptype={providerType} titles={providerTitles} mkHref={mkHref} />}
        <Top10 eyebrow="Critically acclaimed" title={config.topLabel} id="top10" items={byKey[config.top]?.results || []} type={config.type} href={`/browse/${config.top}`} />
        {config.after.map(row)}
        <Genres
          movies={genreMovies}
          shows={genreShows}
          originalLanguage={config.language}
          section={section}
          onlyType={config.type}
        />
        <PlatformCarousel />
      </main>
    </>
  );
}
