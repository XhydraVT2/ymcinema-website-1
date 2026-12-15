
"use client";

import PlayIcon from "./PlayIcon";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import MoviePlayer from "./MoviePlayer";
import { useYmPlaybackGate } from "../lib/ym-auth/useYmPlaybackGate";

const names = Array.from({ length: 7 }, (_, i) => `Watch ${i + 1}`);

export default function WatchExperience({
  movieId,
  imdbId = null,
  type,
  title,
  seasons,
  initialSeason = 1,
  initialEpisode = 1
}) {
  const router = useRouter();
  const [accessError, setAccessError] = useState("");
  const gate = useYmPlaybackGate(() => {
    setStarted(false);
    setLoading(false);
    setAccessError("Viewing access expired. Check My Account.");
  });

  const [selected, setSelected] = useState(0);
  const [started, setStarted] = useState(false);
  const [season, setSeason] = useState(initialSeason);
  const [episode, setEpisode] = useState(initialEpisode);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setSeason(initialSeason);
    setEpisode(initialEpisode);
    setStarted(false);
    setLoading(false);
  }, [movieId, initialSeason, initialEpisode]);

  const updateEpisode = (s, e) => {
    gate.end();
    const nextSeason = Math.min(seasons, Math.max(1, Number(s) || 1));
    const nextEpisode = Math.max(1, Number(e) || 1);

    setSeason(nextSeason);
    setEpisode(nextEpisode);
    setStarted(false);
    setLoading(false);

    router.push(
      `/watch/tv/${movieId}?season=${nextSeason}&episode=${nextEpisode}`,
      { scroll: false }
    );
  };

  const sources = [
    // Watch 1 — Cinevu
    {
      movie: id => `https://cinevu.icu/player.html?type=movie&id=${id}`,
      tv: (id, s, e) => `https://embed.cinevu.icu/embed/tv/${id}/${s}/${e}`,
      sandbox: true
    },

    // Watch 2 — Cinezo
    {
      movie: id => `https://player.cinezo.live/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://player.cinezo.live/embed/tv/${id}/${s}/${e}?autoplay=true`,
      sandbox: true
    },


    // Watch 3 — Vidzen
    {
      movie: id => `https://vidzen.fun/movie/${id}?autoPlay=true`,
      tv: (id, s, e) => `https://vidzen.fun/tv/${id}?season=${s}&episode=${e}&autoPlay=true`,
      sandbox: true
    },

    // Watch 4 — NXsha
    {
      movie: id => `https://nxsha.space/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://nxsha.space/embed/tv/${id}/${s}/${e}?autoplay=true`,
      sandbox: true
    },

    // Watch 5 — Cinesrc
    {
      movie: id => `https://cinesrc.st/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://cinesrc.st/embed/tv/${id}?s=${s}&e=${e}&autoplay=true`,
      sandbox: true
    },

    // Watch 6 — Vidrift
    {
      movie: id => `https://embed.vidrift.net/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://embed.vidrift.net/embed/tv/${id}/${s}/${e}?autoplay=true`,
      sandbox: false
    },

    // Watch 7 — Play4U (IMDb)
    {
      movie: id => `https://play4u.org/${id}?autoplay=1`,
      tv: (id, s, e) => `https://play4u.org/series/${id}/s-${String(s).padStart(2,"0")}/ep-${String(e).padStart(2,"0")}?autoplay=1`,
      requiresImdb: true,
      maskShare: true,
      sandbox: true
    }
  ];

  const source = sources[selected];
  const validImdb = /^tt\d+$/.test(imdbId || "");
  const sourceId = source.requiresImdb ? imdbId : movieId;
  const url = type === "tv"
    ? source.tv(sourceId, season, episode)
    : source.movie(sourceId);

  function choose(i) {
    if (sources[i].requiresImdb && !validImdb) return;
    setSelected(i);
    if (started) {
      setLoading(true);
    }
  }

  async function beginWatch() {
    setAccessError("");

    const result = await gate.begin();

    if (!result.ok) {
      setAccessError(result.error);
      return;
    }

    setStarted(true);
    setLoading(true);
  }

  function stopWatch() {
    gate.end();
    setStarted(false);
    setLoading(false);
  }

  return (
    <div className="watch-content">
      <div className="watch-main">
        <div className="watch-brand">
          YMCINEMA <span>· {type === "tv" ? "SERIES" : "FILM"}</span>
        </div>

        <h1>{title}</h1>

        {accessError && (
          <p role="alert" className="test-stream-alert">
            {accessError} <a href="/account">My Account</a>
          </p>
        )}

        {type === "tv" && (
          <div className="watch-episode-controls">
            <label>
              Season
              <input
                type="number"
                min="1"
                max={seasons}
                value={season}
                onChange={e => updateEpisode(e.target.value, episode)}
              />
            </label>

            <label>
              Episode
              <input
                type="number"
                min="1"
                value={episode}
                onChange={e => updateEpisode(season, e.target.value)}
              />
            </label>
          </div>
        )}

        {!started ? (
          <button
            className="watch-big-play"
            aria-label={`Play ${title} using ${names[selected]}`}
            onClick={beginWatch}
          >
            <PlayIcon /> Play {names[selected]}
          </button>
        ) : (
          <>
            <div className="watch-player-box" aria-label={`${title} player`}>
              {loading && (
                <div className="watch-loading">
                  Connecting to {names[selected]}…
                </div>
              )}

              <iframe
                key={url}
                src={url}
                title={names[selected]}
                allowFullScreen
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                referrerPolicy="no-referrer"
                onLoad={() => setLoading(false)}
                {...(source.sandbox
                  ? {
                      sandbox:
                        "allow-scripts allow-same-origin allow-presentation"
                    }
                  : {})}
              />
{source.maskShare && <div aria-hidden="true" style={{position:"absolute",top:12,right:8,width:52,height:50,background:"#000",zIndex:3,pointerEvents:"auto"}} />}
            </div>

            <div className="watch-controls">
              <button className="watch-close" onClick={stopWatch}>
                ■ Stop playback
              </button>
              <span>Having trouble? Try another Watch source.</span>
            </div>
          </>
        )}
      </div>

      <aside className="watch-sources">
        <div className="watch-sources-title">
          SOURCES
          <span>
            {started
              ? loading
                ? "● Connecting"
                : "● Selected"
              : "● Choose source"}
          </span>
        </div>

        {names.map((name, i) => (
          <button
            key={name}
            className={selected === i ? "active" : ""}
            aria-pressed={selected === i}
            disabled={sources[i].requiresImdb && !validImdb}
            onClick={() => choose(i)}
          >
            <span className="watch-source-dot" />
            {name}
            <small>
              {sources[i].requiresImdb && !validImdb ? "UNAVAILABLE" : selected === i && loading ? "CONNECTING" : "READY"}
            </small>
          </button>
        ))}
      </aside>
    </div>
  );
}
