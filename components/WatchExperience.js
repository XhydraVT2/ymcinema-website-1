
"use client";

import PlayIcon from "./PlayIcon";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePlay4uResume, selectedProfile } from "../lib/ym-auth/usePlay4uResume";
import { useYmPlaybackGate } from "../lib/ym-auth/useYmPlaybackGate";

const names = Array.from({ length: 6 }, (_, i) => `Watch ${i + 1}`);

export default function WatchExperience({
  movieId,
  imdbId = null,
  type,
  title,
  media,
  seasons,
  initialSeason = 1,
  initialEpisode = 1,
  resumeSeries = false
}) {
  const router = useRouter();
  const [accessError, setAccessError] = useState("");
  const gate = useYmPlaybackGate(() => {
    request.current++;
    sync.close();
    setOpening(false);
    setStarted(false);
    setLoading(false);
    setAccessError("Viewing access expired. Check My Account.");
  });

  const [selected, setSelected] = useState(/^tt\d+$/.test(imdbId || "") ? 0 : 1);
  const [started, setStarted] = useState(false);
  const [season, setSeason] = useState(initialSeason);
  const [episode, setEpisode] = useState(initialEpisode);
  const [loading, setLoading] = useState(false);

  const playerFrame = useRef(null);
  const [playFrom, setPlayFrom] = useState(-1);
  const [opening, setOpening] = useState(true);
  const starting = useRef(false);
  const request = useRef(0);
  const progressKey = type === "tv" ? `tv:${movieId}:${season}:${episode}` : `movie:${movieId}`;
  const supportsSync = (i) => [0,2,3,4,5].includes(i);
  const providerFor = (i) => ({0:"play4u",2:"cinezo",3:"vidzen",4:"nxsha",5:"vidrift"})[i] || "play4u";
  const sync = usePlay4uResume({key:progressKey,media,active:started && supportsSync(selected),frame:playerFrame,provider:providerFor(selected)});

  useEffect(() => {
    request.current++;
    setSeason(initialSeason);
    setEpisode(initialEpisode);
    setStarted(false);
    setLoading(false);
    return () => { request.current++; };
  }, [movieId, initialSeason, initialEpisode]);

  const updateEpisode = (s, e) => {
    request.current++;
    sync.close();
    gate.end();
    const nextSeason = Math.min(seasons, Math.max(1, Number(s) || 1));
    const nextEpisode = Math.max(1, Number(e) || 1);

    setSeason(nextSeason);
    setEpisode(nextEpisode);
    setOpening(false);
    setStarted(false);
    setLoading(false);

    router.push(
      `/watch/tv/${movieId}?season=${nextSeason}&episode=${nextEpisode}`,
      { scroll: false }
    );
  };

  const sources = [
    // Watch 1 — Play4U (IMDb)
    {
      movie: id => `https://play4u.org/${id}?autoplay=1`,
      tv: (id, s, e) => `https://play4u.org/series/${id}/s-${String(s).padStart(2,"0")}/ep-${String(e).padStart(2,"0")}?autoplay=1`,
      requiresImdb: true,
      maskShare: true,
      sandbox: true
    },

    // Watch 2 — Cinevu
    {
      movie: id => `https://cinevu.icu/player.html?type=movie&id=${id}`,
      tv: (id, s, e) => `https://embed.cinevu.icu/embed/tv/${id}/${s}/${e}`,
      sandbox: true
    },

    // Watch 3 — Cinezo
    {
      movie: id => `https://player.cinezo.live/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://player.cinezo.live/embed/tv/${id}/${s}/${e}?autoplay=true`,
      sandbox: true
    },


    // Watch 4 — Vidzen
    {
      movie: id => `https://vidzen.fun/movie/${id}?autoPlay=true`,
      tv: (id, s, e) => `https://vidzen.fun/tv/${id}?season=${s}&episode=${e}&autoPlay=true`,
      sandbox: true
    },

    // Watch 5 — NXsha
    {
      movie: id => `https://nxsha.space/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://nxsha.space/embed/tv/${id}/${s}/${e}?autoplay=true`,
      sandbox: true
    },

    // Watch 6 — Vidrift
    {
      movie: id => `https://embed.vidrift.net/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://embed.vidrift.net/embed/tv/${id}/${s}/${e}?autoplay=true`,
      sandbox: false
    }
  ];

  const source = sources[selected];
  const validImdb = /^tt\d+$/.test(imdbId || "");
  const sourceId = source.requiresImdb ? imdbId : movieId;
  const baseUrl = type === "tv"
    ? source.tv(sourceId, season, episode)
    : source.movie(sourceId);
  // Keep the original embedded player route for both play and resume.
  const url = source.requiresImdb && playFrom >= 0
    ? `${baseUrl}&t=${playFrom}`
    : selected===3 && playFrom>=0 ? `${baseUrl}&startAt=${playFrom}`
    : selected===4 && typeof window!=="undefined" ? `${baseUrl}&${new URLSearchParams({history:"1",parent_origin:window.location.origin,history_id:`ym:${progressKey}`})}`
    : baseUrl;

  async function choose(i) {
    if (i === selected || opening || (sources[i].requiresImdb && !validImdb)) return;
    if (started && supportsSync(selected)) sync.close();
    if (started && supportsSync(i)) {
      const attempt = ++request.current;
      setOpening(true);
      const start = await sync.prepare(false,providerFor(i));
      if (attempt !== request.current) { setOpening(false); return; }
      setPlayFrom((i===0 || i===3) && start>0 ? start : -1);
      setOpening(false);
    } else setPlayFrom(-1);
    setSelected(i);
    if (started) setLoading(true);
  }

  async function beginWatch(fromStart = false) {
    if (starting.current) return;
    starting.current=true;
    setAccessError("");
    setOpening(true);
    const attempt = ++request.current;
    try {
      const result = await gate.begin();
      if (attempt !== request.current) return;
      if (!result.ok) {
        setAccessError(result.error);
        return;
      }
      const start = supportsSync(selected) ? await sync.prepare(fromStart,providerFor(selected)) : 0;
      if (attempt !== request.current) { sync.close();return; }
      setPlayFrom((selected===0 || selected===3) && (fromStart || start>0) ? start : -1);
      setStarted(true);
      setLoading(true);
    } catch {
      if(attempt===request.current)setAccessError("Could not start playback. Please try again.");
    } finally {
      starting.current=false;
      if(attempt===request.current)setOpening(false);
    }
  }

  // Arriving on the watch page is the user's Play action. Resolve a series'
  // last unfinished episode only if the URL does not explicitly select one.
  useEffect(()=>{
    let cancelled=false;
    const controller=new AbortController();
    async function autoPlay(){
      if(resumeSeries){
        const profileId=selectedProfile();
        if(profileId){
          try{
            const response=await fetch('/api/ym-progress?'+new URLSearchParams({profileId,seriesId:String(movieId)}),
              {cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])});
            if(response.ok){
              const data=await response.json();
              const record=(data.records||[]).find(r=>typeof r.record_key==="string" && r.record_key.startsWith("tv:"+movieId+":"));
              const parts=record?.record_key.split(":");
              const s=Number(parts?.[2]), e=Number(parts?.[3]);
              if(!cancelled && selectedProfile()===profileId && Number.isInteger(s) && s>=1 && s<=seasons && Number.isInteger(e) && e>=1 && e<=9999 && (s!==initialSeason || e!==initialEpisode)){
                router.replace("/watch/tv/"+movieId+"?season="+s+"&episode="+e,{scroll:false});
                return;
              }
            }
          }catch{}
        }
      }
      if(!cancelled)beginWatch(false);
    }
    const timer=setTimeout(autoPlay,0);
    return ()=>{cancelled=true;clearTimeout(timer);controller.abort();};
  },[type,movieId,initialSeason,initialEpisode,resumeSeries]);

  function stopWatch() {
    request.current++;
    sync.close();
    gate.end();
    setStarted(false);
    setLoading(false);
    setOpening(false);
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
                disabled={opening}
                onChange={e => updateEpisode(e.target.value, episode)}
              />
            </label>

            <label>
              Episode
              <input
                type="number"
                min="1"
                value={episode}
                disabled={opening}
                onChange={e => updateEpisode(season, e.target.value)}
              />
            </label>
          </div>
        )}

        {!started ? (
          <div>
          <button
            disabled={opening}
            className="watch-big-play"
            aria-label={`Play ${title} using ${names[selected]}`}
            onClick={() => beginWatch(false)}
          >
            <PlayIcon /> {opening ? "Preparing…" : selected===0 && sync.resume>0 ? `Resume at ${Math.floor(sync.resume/60)}:${String(sync.resume%60).padStart(2,"0")}` : `Play ${names[selected]}`}
          </button>
          {supportsSync(selected) && sync.resume>0 && <button type="button" disabled={opening} className="watch-close" onClick={()=>beginWatch(true)}>Start from beginning</button>}
          {selected===2 && sync.resume>0 && <p>Saved at {Math.floor(sync.resume/60)}:{String(sync.resume%60).padStart(2,"0")}. Seek there manually in Watch 3.</p>}
          {supportsSync(selected) && sync.notice && <p role="status">{sync.notice}</p>}
          </div>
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
                onLoad={() => { setLoading(false); sync.onPlayerLoad(); }}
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
            {supportsSync(selected) && sync.notice && <p role="status">{sync.notice}</p>}
            {[3,4,5].includes(selected) && sync.manualTarget>0 && <p role="status">Resuming at {Math.floor(sync.manualTarget/60)}:{String(sync.manualTarget%60).padStart(2,"0")}. If the player does not jump there, seek to this time manually. Your saved progress is protected.</p>}
            {selected===2 && sync.manualTarget>0 && <p role="status">Resume at {Math.floor(sync.manualTarget/60)}:{String(sync.manualTarget%60).padStart(2,"0")} in the player. Your saved progress is protected until you reach that position.</p>}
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
            disabled={opening || (sources[i].requiresImdb && !validImdb)}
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
