
"use client";

import PlayIcon from "./PlayIcon";
import { useState } from "react";

// Source order: Watch 1–8
const WATCH_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];
const SOURCES = [
  // Watch 1 - Cinevu
  {
    movie: (id) => `https://cinevu.icu/player.html?type=movie&id=${id}`,
    tv: (id, s, e) => `https://embed.cinevu.icu/embed/tv/${id}/${s}/${e}`,
    sandbox: true,
  },

  // Watch 2 - Cinezo
  {
    movie: (id) => `https://player.cinezo.live/embed/movie/${id}?autoplay=true`,
    tv: (id, s, e) => `https://player.cinezo.live/embed/tv/${id}/${s}/${e}?autoplay=true`,
    sandbox: true,
  },


  // Watch 3 - Vidzen
  {
    movie: (id) => `https://vidzen.fun/movie/${id}?autoPlay=true`,
    tv: (id, s, e) => `https://vidzen.fun/tv/${id}?season=${s}&episode=${e}&autoPlay=true`,
    sandbox: true,
  },

  // Watch 4 - NXsha
  {
    movie: (id) => `https://nxsha.space/embed/movie/${id}?autoplay=true`,
    tv: (id, s, e) => `https://nxsha.space/embed/tv/${id}/${s}/${e}?autoplay=true`,
    sandbox: true,
  },

  // Watch 5 - Cinesrc
  {
    movie: (id) => `https://cinesrc.st/embed/movie/${id}?autoplay=true`,
    tv: (id, s, e) => `https://cinesrc.st/embed/tv/${id}?s=${s}&e=${e}&autoplay=true`,
    sandbox: true,
  },

  // Watch 6 - Vidrift
  {
    movie: (id) => `https://embed.vidrift.net/embed/movie/${id}?autoplay=true`,
    tv: (id, s, e) => `https://embed.vidrift.net/embed/tv/${id}/${s}/${e}?autoplay=true`,
    sandbox: false,
  },

    // Watch 7 — Play4U (IMDb)
    {
      movie: id => `https://play4u.org/${id}?autoplay=1`,
      tv: (id, s, e) => `https://play4u.org/series/${id}/s-${String(s).padStart(2,"0")}/ep-${String(e).padStart(2,"0")}?autoplay=1`,
      requiresImdb: true,
      maskShare: true,
      sandbox: true
    },

  // Watch 8 - Rivestream (legacy)
  {
    movie: (id) => `https://rivestream.ru/watch?type=movie&id=${id}&autoplay=true`,
    tv: (id, s, e) => `https://rivestream.ru/watch?type=tv&id=${id}&season=${s}&episode=${e}&autoplay=true`,
    sandbox: true,
  },
];

export default function MoviePlayer({ movieId, imdbId = null, type = "movie" }) {
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);

  const source = SOURCES[selected];
  const validImdb = /^tt\d+$/.test(imdbId || "");
  const id = encodeURIComponent(source.requiresImdb ? imdbId : movieId);

  const url =
    type === "tv"
      ? source.tv(id, season, episode)
      : source.movie(id);

  const stop = () => setPlaying(false);

  return (
    <section id="watch" className="movie-player-section">
      <div className="movie-player-heading">
        <div>
          <small>YMCINEMA</small>
          <h2>Watch {type === "tv" ? "episode" : "movie"}</h2>
        </div>

        <label htmlFor="movie-source">Server</label>

        <select
          id="movie-source"
          value={selected}
          onChange={(e) => {
            setSelected(Number(e.target.value));
            stop();
          }}
        >
          {SOURCES.map((_, index) => (
            <option key={index} value={index} disabled={SOURCES[index].requiresImdb && !validImdb}>
              Watch {WATCH_NUMBERS[index]}
            </option>
          ))}
        </select>
      </div>

      {type === "tv" && (
        <div className="movie-player-episodes">
          <label>
            Season
            <input
              aria-label="Season"
              type="number"
              min="1"
              value={season}
              onChange={(e) => {
                setSeason(Math.max(1, Number(e.target.value) || 1));
                stop();
              }}
            />
          </label>

          <label>
            Episode
            <input
              aria-label="Episode"
              type="number"
              min="1"
              value={episode}
              onChange={(e) => {
                setEpisode(Math.max(1, Number(e.target.value) || 1));
                stop();
              }}
            />
          </label>
        </div>
      )}

      <div className="movie-player-frame">
        {playing ? (
          <>
          <iframe
            key={url}
            src={url}
            title={`Watch ${WATCH_NUMBERS[selected]} player`}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="no-referrer"
            loading="lazy"
            {...(
              source.sandbox
                ? {
                    sandbox:
                      "allow-scripts allow-same-origin allow-presentation",
                  }
                : {}
            )}
          />
          {source.maskShare && <div aria-hidden="true" style={{position:"absolute",top:12,right:8,width:52,height:50,background:"#000",zIndex:3,pointerEvents:"auto"}} />}
          </>
        ) : (
          <div className="movie-player-idle">
            <button
              className="btn primary"
              type="button"
              onClick={() => setPlaying(true)}
            >
              <PlayIcon /> Play now
            </button>
          </div>
        )}
      </div>

      {playing && (
        <button
          className="movie-player-stop"
          type="button"
          onClick={stop}
        >
          ■ Stop playback
        </button>
      )}
    </section>
  );
}
