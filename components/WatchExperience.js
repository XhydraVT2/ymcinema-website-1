
"use client";

import PlayIcon from "./PlayIcon";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePlay4uResume, selectedProfile } from "../lib/ym-auth/usePlay4uResume";
import { useYmPlaybackGate } from "../lib/ym-auth/useYmPlaybackGate";
import { smartOrder, nextSmartWatch, SMART_RESUME_TIMEOUT_MS, WATCH_PROVIDERS, readPreferredWatch, rememberWatch } from "../lib/ym-auth/smart-resume.mjs";

const names = Array.from({ length: 6 }, (_, i) => `Watch ${i + 1}`);
function formatPlaybackTime(seconds){
  const t=Math.max(0,Math.floor(Number(seconds)||0));
  const h=Math.floor(t/3600),m=Math.floor(t/60)%60,sec=t%60;
  return h? `${h}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}` : `${m}:${String(sec).padStart(2,"0")}`;
}
const CINEVU_ORIGINS=new Set(["https://cinevu.icu","https://embed.cinevu.icu"]);
const diagnosticMode=()=>typeof window!=="undefined" && new URLSearchParams(window.location.search).get("cinevuTest")==="1";

// Only collect playback-related primitive values. Do not record URLs,
// headers, tokens, personal data, or arbitrary message payloads.
function cinevuFields(data){
  if(typeof data==="string"){
    if(data.length>16000)return null;
    try{data=JSON.parse(data)}catch{return /^[a-zA-Z0-9_.:-]{1,48}$/.test(data)?{event:data}:null;}
  }
  if(!data || typeof data!=="object")return null;
  const fields={};
  const eventKeys=new Set(["type","event","eventType","name","action","method","status","state","player_status","playerStatus"]);
  const numberKeys=new Set(["currentTime","duration","position","time","progress","percent","percentage","played","elapsed","current_time","player_progress","player_duration","timestamp","season","episode"]);
  const boolKeys=new Set(["paused","playing","ended","ready","seeking"]);
  function inspect(v,depth,path){
    if(!v || typeof v!=="object" || depth>3)return;
    for(const [k,x] of Object.entries(v).slice(0,50)){
      const key=path?path+"."+k:k;
      if(eventKeys.has(k) && typeof x==="string" && /^[a-zA-Z0-9_.:-]{1,48}$/.test(x))fields[key]=x;
      else if(numberKeys.has(k) && typeof x==="number" && Number.isFinite(x))fields[key]=x;
      else if(boolKeys.has(k) && typeof x==="boolean")fields[key]=x;
      else if(["data","payload","detail","value","playback","player","state","progress","event","message"].includes(k))inspect(x,depth+1,key);
    }
  }
  inspect(data,0,"");
  return fields;
}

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
    clearSmart();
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
  const [cinevuTest,setCinevuTest]=useState(false);
  const [cinevuEvents,setCinevuEvents]=useState([]);
  const [cinevuCount,setCinevuCount]=useState(0);
  useEffect(()=>{setCinevuTest(diagnosticMode());},[]);

  const playerFrame = useRef(null);
  const [playFrom, setPlayFrom] = useState(-1);
  const [opening, setOpening] = useState(true);
  const starting = useRef(false);
  const request = useRef(0);
  const manualChoice = useRef(false);
  const smart = useRef(null);
  const [smartStatus, setSmartStatus] = useState(null);
  const [frameRevision, setFrameRevision] = useState(0);
  const activeSessionId = useRef(null);
  const progressKey = type === "tv" ? `tv:${movieId}:${season}:${episode}` : `movie:${movieId}`;
  const supportsSync = (i) => !diagnosticMode() && [0,2,3,4,5].includes(i);
  const providerFor = (i) => WATCH_PROVIDERS[i];
  const sync = usePlay4uResume({key:progressKey,media,active:started && supportsSync(selected) && !opening,frame:playerFrame,provider:providerFor(selected),attemptId:frameRevision,onResult:handleResult});

  useEffect(() => {
    request.current++;
    setSeason(initialSeason);
    setEpisode(initialEpisode);
    setStarted(false);
    setLoading(false);
    return () => { request.current++; smart.current=null; activeSessionId.current=null; sync.close(); };
  }, [movieId, initialSeason, initialEpisode]);

  useEffect(()=>{
    if(!cinevuTest || selected!==1)return;
    function listener(event){
      if(!CINEVU_ORIGINS.has(event.origin) || !playerFrame.current?.contentWindow)return;
      const fields=cinevuFields(event.data);
      if(fields===null)return;
      const direct=event.source===playerFrame.current.contentWindow;
      // Both known Cinevu origins are checked, including a possible nested
      // Luma player. This is read-only diagnostics, never a sync write.
      setCinevuCount(n=>n+1);
      setCinevuEvents(prev=>[{at:new Date().toLocaleTimeString(),origin:event.origin,frame:direct?"direct":"nested/other",fields},...prev].slice(0,30));
    }
    window.addEventListener("message",listener);
    return ()=>window.removeEventListener("message",listener);
  },[cinevuTest,selected]);

  const updateEpisode = (s, e) => {
    request.current++;
    clearSmart();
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

  function clearSmart() {
    smart.current = null;
    setSmartStatus(null);
  }

  function loadAttempt(i, prepared, fromStart=false) {
    const seconds=prepared?.seconds || 0;
    activeSessionId.current=prepared?.id ?? null;
    setSelected(i);
    setPlayFrom((i===0 || i===3) && (fromStart || seconds>0 || prepared?.mode==="play") ? seconds : -1);
    setFrameRevision(n=>n+1);
    setStarted(true);
    setLoading(true);
  }

  function handleResult(event) {
    // The hook validates origin, frame, title, episode, profile and timeline.
    if(event.id!==activeSessionId.current || event.key!==progressKey || event.profileId!==selectedProfile())return;
    const i=WATCH_PROVIDERS.indexOf(event.provider);
    if(event.state==="confirmed"){
      try { rememberWatch(window.localStorage,event.profileId,event.key,i); } catch {}
    }
    const cycle=smart.current;
    if(!cycle || cycle.id!==event.id || cycle.switching || cycle.profileId!==event.profileId)return;
    if(event.state==="confirmed"){
      smart.current=null;
      setSmartStatus({phase:"confirmed",mode:cycle.mode,target:event.position,source:i});
    }else if(event.state==="failed"){
      void advanceSmart(cycle,event.reason);
    }
  }

  async function advanceSmart(cycle,reason) {
    if(smart.current!==cycle || cycle.switching)return;
    if(cycle.profileId!==selectedProfile()){stopWatch();return;}
    const next=nextSmartWatch(cycle);
    if(next===null){
      smart.current=null;
      setSmartStatus({phase:"exhausted",mode:cycle.mode,target:cycle.target,reason});
      setLoading(false);
      return;
    }
    cycle.switching=true;
    const attempt=++request.current;
    setOpening(true);
    setSmartStatus({phase:"switching",mode:cycle.mode,target:cycle.target,source:next});
    // Close the failed attempt before requesting another. Unacknowledged
    // startup attempts have no writable progress, even during page navigation.
    sync.close();
    const prepared=await sync.prepare(cycle.restart,providerFor(next),{smart:true});
    if(attempt!==request.current || smart.current!==cycle)return;
    if(!prepared.ok || !prepared.smart || prepared.mode!==cycle.mode || cycle.profileId!==selectedProfile()){
      smart.current=null;
      activeSessionId.current=null;
      sync.close();
      gate.end();
      setStarted(false);
      setOpening(false);
      setLoading(false);
      setSmartStatus({phase:"interrupted",mode:cycle.mode,target:cycle.target});
      return;
    }
    cycle.index++;
    cycle.id=prepared.id;
    cycle.target=prepared.seconds;
    cycle.switching=false;
    loadAttempt(next,prepared);
    setSmartStatus({phase:"trying",mode:cycle.mode,target:cycle.target,source:next,index:cycle.index,total:cycle.order.length});
    setOpening(false);
  }

  useEffect(()=>{
    if(!started || opening || smartStatus?.phase!=="trying")return;
    const cycle=smart.current;
    if(!cycle)return;
    // Frame load alone is not success. Wait for a validated advancing or resumed timeline.
    // Only spend the timeout while the viewer's tab is visible.
    let visibleMs=0;
    const timer=setInterval(()=>{
      if(smart.current!==cycle || cycle.switching)return;
      if(document.visibilityState==="visible")visibleMs+=1000;
      if(visibleMs>=SMART_RESUME_TIMEOUT_MS){clearInterval(timer);void advanceSmart(cycle,"timeout");}
    },1000);
    return ()=>clearInterval(timer);
  },[started,opening,frameRevision,smartStatus?.phase]);

  async function choose(i) {
    if (opening || (sources[i].requiresImdb && !validImdb)) return;
    manualChoice.current=true;
    clearSmart();
    if(i===selected)return;
    if (!started) { setPlayFrom(-1); setSelected(i); return; }
    sync.close();
    if (supportsSync(i)) {
      const attempt = ++request.current;
      setOpening(true);
      const prepared = await sync.prepare(false,providerFor(i));
      if (attempt !== request.current) return;
      if(prepared.cancelled || (prepared.profileId && prepared.profileId!==selectedProfile())){
        stopWatch();
        return;
      }
      loadAttempt(i,prepared);
      setOpening(false);
    } else {
      loadAttempt(i,null);
    }
  }

  async function beginWatch(fromStart = false) {
    if (starting.current) return;
    starting.current=true;
    clearSmart();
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
      let i=selected,order=null,prepared=null;
      const allowSmart=!manualChoice.current && !diagnosticMode();
      if(allowSmart){
        // Both fresh playback and resume use the same ordered fallback.
        // Read the exact movie/episode's cloud history before selecting a Watch.
        prepared=await sync.prepare(fromStart,providerFor(selected),{
          select:(_seconds,profileId)=>{
            let preferred=null;
            try { preferred=readPreferredWatch(window.localStorage,profileId,progressKey); } catch {}
            order=smartOrder(validImdb,preferred);
            i=order[0];
            return {provider:providerFor(i),smart:true};
          }
        });
      }else if(supportsSync(selected)){
        prepared=await sync.prepare(fromStart,providerFor(selected));
      }
      if (attempt !== request.current) return;
      if(prepared?.cancelled || (prepared?.profileId && prepared.profileId!==selectedProfile())){
        gate.end();
        setAccessError("Viewer profile changed. Please try again.");
        return;
      }
      if(prepared?.smart && order?.length){
        smart.current={order,index:0,id:prepared.id,profileId:prepared.profileId,target:prepared.seconds,mode:prepared.mode,restart:fromStart,switching:false};
        setSmartStatus({phase:"trying",mode:prepared.mode,target:prepared.seconds,source:i,index:0,total:order.length});
      }
      loadAttempt(i,prepared,fromStart);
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
      if(diagnosticMode()){
        setSelected(1);
        setOpening(false);
        return;
      }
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
    clearSmart();
    activeSessionId.current=null;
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
        {cinevuTest && <p role="status">Cinevu timestamp test. Your profile progress will not be updated by this test.</p>}

        {accessError && (
          <p role="alert" className="test-stream-alert">
            {accessError} <a href="/account">My Account</a>
          </p>
        )}

        {smartStatus && <p role="status" aria-live="polite" style={{margin:"12px 0",color:"#e7e1e9"}}>
          {smartStatus.phase==="trying" && `${smartStatus.mode==="resume"?"Smart Resume":"Smart Play"} · ${names[smartStatus.source]} (${smartStatus.index+1}/${smartStatus.total}) · ${smartStatus.mode==="resume"?"Checking "+formatPlaybackTime(smartStatus.target):"Checking playback"}`}
          {smartStatus.phase==="switching" && `Trying ${names[smartStatus.source]}${smartStatus.mode==="resume"?" at your saved position":""}…`}
          {smartStatus.phase==="confirmed" && (smartStatus.mode==="resume"?`Resumed at ${formatPlaybackTime(smartStatus.target)} · ${names[smartStatus.source]}`:`Playing · ${names[smartStatus.source]}`)}
          {smartStatus.phase==="exhausted" && (smartStatus.mode==="resume"?`No source confirmed the resume position. Your saved time (${formatPlaybackTime(smartStatus.target)}) is protected. Choose a Watch source and seek manually if needed.`:"No source confirmed playback. Choose a Watch source manually or press Play in the embedded player.")}
          {smartStatus.phase==="interrupted" && "Could not refresh your playback history. Try again."}
        </p>}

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
            aria-label={`Play ${title}${manualChoice.current?" using "+names[selected]:""}`}
            onClick={() => beginWatch(false)}
          >
            <PlayIcon /> {opening ? "Preparing…" : sync.resume>0 && !manualChoice.current ? `Resume at ${formatPlaybackTime(sync.resume)}` : manualChoice.current||cinevuTest ? `Play ${names[selected]}` : "Play"}
          </button>
          {!diagnosticMode() && sync.resume>0 && <button type="button" disabled={opening} className="watch-close" onClick={()=>beginWatch(true)}>Start from beginning</button>}
          {selected===2 && sync.resume>0 && <p>Saved at {formatPlaybackTime(sync.resume)}. Seek there manually in Watch 3.</p>}
          {supportsSync(selected) && sync.notice && <p role="status">{sync.notice}</p>}
          </div>
        ) : (
          <>
            <div className="watch-player-box" aria-label={`${title} player`}>
              {(loading || opening) && (
                <div className="watch-loading">
                  Connecting to {names[smartStatus?.phase==="switching" ? smartStatus.source : selected]}…
                </div>
              )}

              {!opening && <iframe
                ref={playerFrame}
                key={frameRevision+":"+url}
                src={url}
                title={names[selected]}
                allowFullScreen
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write 'none'; web-share 'none'"
                referrerPolicy="no-referrer"
                onLoad={(event) => { if(event.currentTarget!==playerFrame.current)return;setLoading(false);sync.onPlayerLoad(); }}
                onError={(event) => {
                  if(event.currentTarget!==playerFrame.current)return;
                  setLoading(false);
                  const cycle=smart.current;
                  if(cycle)void advanceSmart(cycle,"iframe-error");
                }}
                {...(source.sandbox
                  ? {
                      sandbox:
                        "allow-scripts allow-same-origin allow-presentation"
                    }
                  : {})}
              />}
{!opening && source.maskShare && <div aria-hidden="true" style={{position:"absolute",top:12,right:8,width:52,height:50,background:"#000",zIndex:3,pointerEvents:"auto"}} />}
            </div>

            <div className="watch-controls">
              <button className="watch-close" onClick={stopWatch}>
                ■ Stop playback
              </button>
              {smartStatus?.phase==="trying" && <>
                <button type="button" className="watch-close" onClick={()=>{const cycle=smart.current;if(cycle)void advanceSmart(cycle,"manual-next");}}>Try next source</button>
                <button type="button" className="watch-close" onClick={()=>{manualChoice.current=true;clearSmart();}}>Keep this source</button>
              </>}
              <span>Having trouble? Choose another Watch source.</span>
            </div>
            {cinevuTest && selected===1 && <details open style={{marginTop:14,padding:14,border:"1px solid #ffffff30",borderRadius:10,background:"#17171e"}}>
              <summary>Cinevu timestamp diagnostic — {cinevuCount} messages</summary>
              <p style={{fontSize:13,marginTop:8}}>Play for 20 seconds, seek forward, then pause. Copy these results, including zero messages if none arrive.</p>
              <pre style={{maxHeight:240,overflow:"auto",whiteSpace:"pre-wrap",fontSize:12}}>{cinevuEvents.length?JSON.stringify(cinevuEvents,null,2):"No Cinevu playback messages received."}</pre>
              <button type="button" className="watch-close" onClick={()=>{navigator.clipboard?.writeText(JSON.stringify({count:cinevuCount,events:cinevuEvents},null,2)).catch(()=>{});}}>Copy results</button>
              <button type="button" className="watch-close" onClick={()=>{setCinevuEvents([]);setCinevuCount(0);}}>Clear</button>
            </details>}
            {supportsSync(selected) && sync.notice && smartStatus?.phase!=="switching" && <p role="status">{sync.notice}</p>}
            {smartStatus?.phase!=="trying" && smartStatus?.phase!=="switching" && [0,3,4,5].includes(selected) && sync.manualTarget>0 && !sync.notice && <p role="status">Resuming at {formatPlaybackTime(sync.manualTarget)}. If the player does not jump there, seek to this time manually. Your saved progress is protected.</p>}
            {selected===2 && sync.manualTarget>0 && <p role="status">Resume at {formatPlaybackTime(sync.manualTarget)} in the player. Your saved progress is protected until you reach that position.</p>}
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
