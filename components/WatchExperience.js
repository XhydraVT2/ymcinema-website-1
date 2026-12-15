
"use client";

import PlayIcon from "./PlayIcon";
import { useState, useEffect, useRef } from "react";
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

  // First-party diagnostic: observe only voluntary messages from Play4U.
  const playerFrame = useRef(null);
  const [resumeEvents, setResumeEvents] = useState([]);
  const [messageCount, setMessageCount] = useState(0);
  useEffect(() => {
    setResumeEvents([]);
    setMessageCount(0);
    if (selected !== 6 || !started) return;
    function onMessage(event) {
      if (event.origin !== "https://play4u.org" ||
          event.source !== playerFrame.current?.contentWindow) return;
      let data = event.data;
      if (typeof data === "string") {
        if (data.length > 20000) return;
        try { data = JSON.parse(data); }
        catch { data = { event: data }; }
      }
      if (!data || typeof data !== "object") return;
      const eventName = [data.event, data.type, data.name, data.action, data.method]
        .find(value => typeof value === "string" && /^[a-zA-Z0-9_.:-]{1,48}$/.test(value)) || "message";
      const fields = {};
      const candidates = [data, data.data, data.payload, data.detail, data.value];
      for (const container of candidates) {
        if (!container || typeof container !== "object") continue;
        for (const key of ["currentTime","position","positionSeconds","time","seconds","duration","progress","played","percent","paused","playing"]) {
          const value = container[key];
          if (typeof value === "boolean" ||
              (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12)) {
            fields[key] = value;
          }
        }
      }
      // Record names and numeric/boolean fields only, no URLs, tokens or raw payload.
      setMessageCount(count => count + 1);
      setResumeEvents(events => [{ at: new Date().toLocaleTimeString(), event: eventName, fields }, ...events].slice(0, 12));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [selected, started, movieId, season, episode]);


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
                ref={playerFrame}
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
            {source.requiresImdb && (
              <details open style={{marginTop:12,padding:"12px",border:"1px solid #ffffff30",borderRadius:10,background:"#15151b"}}>
                <summary>Resume compatibility test — {messageCount} messages</summary>
                <p style={{fontSize:13,marginTop:8}}>Play for 30 seconds, pause, seek forward, then resume. A supported player may send timing events here.</p>
                <pre style={{fontSize:12,overflowX:"auto",whiteSpace:"pre-wrap",maxHeight:240,overflowY:"auto"}}>{resumeEvents.length ? JSON.stringify(resumeEvents,null,2) : "No playback messages received yet."}</pre>
                <button type="button" onClick={() => {setResumeEvents([]);setMessageCount(0);}}>Clear messages</button>
              </details>
            )}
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
