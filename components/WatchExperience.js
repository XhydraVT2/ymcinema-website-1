
"use client";

import PlayIcon from "./PlayIcon";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePlay4uResume } from "../lib/ym-auth/usePlay4uResume";
import { useYmPlaybackGate } from "../lib/ym-auth/useYmPlaybackGate";

const names = Array.from({ length: 7 }, (_, i) => `Watch ${i + 1}`);

export default function WatchExperience({
  movieId,
  imdbId = null,
  type,
  title,
  media,
  seasons,
  initialSeason = 1,
  initialEpisode = 1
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
  const [resumeTest,setResumeTest] = useState(false);
  const [testEvents,setTestEvents] = useState([]);
  const [testCount,setTestCount] = useState(0);
  useEffect(()=>{
    setResumeTest(new URLSearchParams(window.location.search).get("resumeTest")==="1");
  },[]);
  const [playFrom, setPlayFrom] = useState(-1);
  const [opening, setOpening] = useState(false);
  const request = useRef(0);
  const progressKey = type === "tv" ? `tv:${movieId}:${season}:${episode}` : `movie:${movieId}`;
  const sync = usePlay4uResume({key:progressKey,media,active:started && selected===0,frame:playerFrame});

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

    // Watch 6 — Cinesrc
    {
      movie: id => `https://cinesrc.st/embed/movie/${id}?autoplay=true`,
      tv: (id, s, e) => `https://cinesrc.st/embed/tv/${id}?s=${s}&e=${e}&autoplay=true`,
      sandbox: true
    },

    // Watch 7 — Vidrift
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
  const regularUrl = source.requiresImdb && playFrom >= 0
    ? `${baseUrl}&t=${playFrom}`
    : baseUrl;
  // Opt-in test only. No writes to the shared library from unverified sources.
  const testActive = resumeTest && selected > 0;
  const testTime = 120;
  const url = testActive ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}t=${testTime}` : regularUrl;
  useEffect(()=>{
    setTestEvents([]);
    setTestCount(0);
    if(!testActive || !started)return;
    const origin = new URL(baseUrl).origin;
    function onMessage(event){
      if(event.origin !== origin || event.source !== playerFrame.current?.contentWindow)return;
      let data=event.data;
      if(typeof data==="string"){
        if(data.length>20000)return;
        try{data=JSON.parse(data);}catch{data={event:data};}
      }
      if(!data || typeof data!=="object")return;
      const name=[data.event,data.type,data.name,data.action,data.method]
        .find(v=>typeof v==="string" && /^[a-zA-Z0-9_.:-]{1,48}$/.test(v))||"message";
      const fields={};
      for(const c of [data,data.data,data.payload,data.detail,data.value,data.info]){
        if(!c || typeof c!=="object")continue;
        for(const key of ["currentTime","position","positionSeconds","time","seconds","duration","progress","played","percent","paused","playing","ended","errorCode"]){
          const value=c[key];
          if(typeof value==="boolean" || (typeof value==="number" && Number.isFinite(value) && Math.abs(value)<=1e12))fields[key]=value;
        }
      }
      setTestCount(n=>n+1);
      setTestEvents(events=>[{at:new Date().toLocaleTimeString(),event:name,fields},...events].slice(0,20));
    }
    window.addEventListener("message",onMessage);
    return ()=>window.removeEventListener("message",onMessage);
  },[testActive,started,baseUrl]);

  async function choose(i) {
    if (i === selected || opening || (sources[i].requiresImdb && !validImdb)) return;
    if (started && selected === 0) sync.close();
    if (started && i === 0) {
      const attempt = ++request.current;
      setOpening(true);
      const start = await sync.prepare();
      if (attempt !== request.current) { setOpening(false); return; }
      setPlayFrom(start>0 ? start : -1);
      setOpening(false);
    } else setPlayFrom(-1);
    setSelected(i);
    if (started) setLoading(true);
  }

  async function beginWatch(fromStart = false) {
    if (opening) return;
    setAccessError("");
    setOpening(true);
    const attempt = ++request.current;
    const result = await gate.begin();
    if (attempt !== request.current) {setOpening(false);return;}
    if (!result.ok) {
      setAccessError(result.error);
      setOpening(false);
      return;
    }
    const start = selected === 0 ? await sync.prepare(fromStart) : 0;
    if (attempt !== request.current) { sync.close();setOpening(false);return; }
    setPlayFrom(selected===0 && (fromStart || start>0) ? start : -1);
    setStarted(true);
    setLoading(true);
    setOpening(false);
  }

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
          <div>
          <button
            disabled={opening}
            className="watch-big-play"
            aria-label={`Play ${title} using ${names[selected]}`}
            onClick={() => beginWatch(false)}
          >
            <PlayIcon /> {opening ? "Preparing…" : selected===0 && sync.resume>0 ? `Resume at ${Math.floor(sync.resume/60)}:${String(sync.resume%60).padStart(2,"0")}` : `Play ${names[selected]}`}
          </button>
          {selected===0 && sync.resume>0 && <button type="button" disabled={opening} className="watch-close" onClick={()=>beginWatch(true)}>Start from beginning</button>}
          {selected===0 && sync.notice && <p role="status">{sync.notice}</p>}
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
            {source.requiresImdb && sync.notice && <p role="status">{sync.notice}</p>}
            {testActive && <details open style={{marginTop:12,padding:12,border:"1px solid #ffffff30",borderRadius:10,background:"#15151b"}}>
              <summary>{names[selected]} resume test — {testCount} messages</summary>
              <p style={{fontSize:13,marginTop:8}}>Requested start: 2:00. Check the player time, then play for 20 seconds, pause and seek forward. No test events are saved to your profile.</p>
              <pre style={{fontSize:12,overflowX:"auto",whiteSpace:"pre-wrap",maxHeight:260,overflowY:"auto"}}>{testEvents.length?JSON.stringify(testEvents,null,2):"No playback messages received yet."}</pre>
            </details>}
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
