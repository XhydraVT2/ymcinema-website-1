"use client";

import { useEffect, useRef, useState } from "react";
import PlayIcon from "../../components/PlayIcon";
import CarouselRail from "../../components/CarouselRail";
import { organizeLiveTv } from "../../lib/live-tv-sections.mjs";
import { useYmPlaybackGate } from "../../lib/ym-auth/useYmPlaybackGate";
import styles from "./live-tv.module.css";
import { prefersNativeHls, playbackMode, playbackDiagnostic } from "../../lib/live-tv-playback.mjs";

const statusNames = { live: "LIVE", upcoming: "UPCOMING", ended: "ENDED", unknown: "LISTED" };

function EventInfo({ event }) {
  return <>
    <span className={styles.eventTop}>
      <span>{event.sport}</span>
      <span className={event.status === "live" ? styles.liveBadge : styles.badge}>{statusNames[event.status] || "LISTED"}</span>
    </span>
    <strong>{event.title}</strong>
    {event.start !== null && <time dateTime={new Date(event.start).toISOString()}>{new Date(event.start).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>}
  </>;
}

// Dedicated live renderer: existing HLS dependency, native Safari playback,
// familiar YMCINEMA player styling. Never calls video.play() automatically.
function LiveVideo({ source, onFailure }) {
  const videoRef = useRef(null);
  const failureRef = useRef(onFailure);
  failureRef.current = onFailure;

  useEffect(() => {
    const video = videoRef.current;
    let cancelled = false;
    let failed = false;
    let hls;
    let mode = "initializing";
    const fail = (type, detail, status) => {
      if (cancelled || failed) return;
      failed = true;
      const diagnostic = playbackDiagnostic(mode, type, detail, status);
      console.warn("[YMCINEMA Live TV]", diagnostic);
      failureRef.current("This stream could not load (" + diagnostic + "). Try another Watch option or reconnect for fresh links.");
    };
    const nativeError = () => fail("mediaError", "MEDIA_ERR_" + (video.error?.code || 0));
    video.addEventListener("error", nativeError);
    function nativeLoad() {
      mode = "native";
      video.src = source.url;
      video.load();
    }
    async function load() {
      try {
        if (source.format !== "HLS") return nativeLoad();
        const nativeSupported = Boolean(video.canPlayType("application/vnd.apple.mpegurl"));
        const nativePreferred = prefersNativeHls(navigator);
        // Apple browsers retain their proven native playback path.
        if (nativePreferred && nativeSupported) return nativeLoad();

        let Hls;
        try { ({ default: Hls } = await import("hls.js")); }
        catch {
          if (cancelled) return;
          if (nativeSupported) return nativeLoad();
          return fail("initializationError", "hlsImportFailed");
        }
        if (cancelled) return;
        mode = playbackMode({ nativePreferred, nativeSupported, hlsSupported: Hls.isSupported() });
        if (mode === "native") return nativeLoad();
        if (mode === "unsupported") return fail("unsupportedPlayback", "noHlsSupport");
        hls = new Hls({ enableWorker: true });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) fail(data.type, data.details, data.response?.code ?? data.networkDetails?.status);
        });
        hls.loadSource(source.url);
        hls.attachMedia(video);
      } catch { fail("initializationError", "playerSetupFailed"); }
    }
    load();
    return () => {
      cancelled = true;
      video.removeEventListener("error", nativeError);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [source]);

  return <div className="test-stream-video-wrap">
    <video ref={videoRef} controls playsInline preload="metadata" className="test-stream-video" aria-label={source.label + " live player"} />
  </div>;
}

async function request(url, options = {}) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Request unavailable. Please try again.");
  return data;
}

export default function LiveTv() {
  const [catalog, setCatalog] = useState(null);
  const [sportFilter, setSportFilter] = useState("all");
  const [heroChoice, setHeroChoice] = useState(null);
  const [catalogError, setCatalogError] = useState("");
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [event, setEvent] = useState(null);
  const [sources, setSources] = useState([]);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const pending = useRef(null);
  const mounted = useRef(false);
  const playerSection = useRef(null);
  const sessionReady = useRef(false);
  const releasePending = useRef(Promise.resolve());
  const gate = useYmPlaybackGate(() => {
    sessionReady.current = false;
    pending.current?.abort();
    setActive(-1);
    setSources([]);
    setBusy(false);
    setError("Your viewing session expired. Reconnect or check My Account.");
  });
  const gateRef = useRef(gate);
  gateRef.current = gate;

  useEffect(() => {
    mounted.current = true;
    const leave = () => {
      pending.current?.abort();
      sessionReady.current = false;
      releasePending.current = gateRef.current.end();
      setActive(-1);
      setSources([]);
      setBusy(false);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      mounted.current = false;
      pending.current?.abort();
      window.removeEventListener("pagehide", leave);
      gateRef.current.end();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setCatalogLoading(true);
    setCatalogError("");
    request("/api/live-tv/catalog", { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setCatalog(data); })
      .catch(err => { if (!controller.signal.aborted) { setCatalog(null); setCatalogError(err.message); } })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (event) playerSection.current?.scrollIntoView({ block: "start", behavior: "auto" });
  }, [event]);

  function stop() {
    pending.current?.abort();
    sessionReady.current = false;
    const release = gate.end();
    releasePending.current = Promise.all([releasePending.current, release]);
    setActive(-1);
    setSources([]);
    setBusy(false);
    setFailed(false);
    setError("");
  }

  async function open(item) {
    // Serialize starts so a late gate response cannot replace a newer session.
    if (pending.current) return;
    stop();
    setEvent(item);
    setBusy(true);
    const controller = new AbortController();
    pending.current = controller;
    try {
      await releasePending.current;
      if (controller.signal.aborted || !mounted.current) return;
      const permission = await gate.begin();
      if (controller.signal.aborted || !mounted.current) {
        await gate.end();
        return;
      }
      if (!permission.ok || !permission.sessionToken) throw new Error(permission.error || "Private viewing access is required.");
      sessionReady.current = true;
      const data = await request("/api/live-tv/streams", {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, sessionToken: permission.sessionToken }),
      });
      if (controller.signal.aborted || !mounted.current) return;
      if (!Array.isArray(data.streams) || !data.streams.length) throw new Error("No compatible streams are available for this event right now.");
      setSources(data.streams);
    } catch (err) {
      sessionReady.current = false;
      await gate.end();
      if (!controller.signal.aborted && mounted.current) setError(err.message || "Unable to connect.");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (mounted.current) setBusy(false);
    }
  }

  function choose(index) {
    if (!sessionReady.current || busy || !sources[index]) return;
    setError("");
    setFailed(false);
    setActive(index);
  }
  function fail(message) {
    // Keep the other source choices available but remove the failed media.
    setActive(-1);
    setFailed(true);
    setError(message);
  }

  const featured = catalog?.featured;
  const groups = Array.isArray(catalog?.groups) ? catalog.groups : [];
  const { sections, tabs } = organizeLiveTv(groups);
  const activeSport = tabs.some(tab => tab.id === sportFilter) ? sportFilter : "all";
  const visibleSections = activeSport === "all" ? sections : sections.filter(group => group.sportId === activeSport);
  const hasEvents = sections.length > 0;
  // Feature only real cricket listings, with the live provider selection first.
  const allCricket = groups.find(group => group.id === "all-cricket")?.events || [];
  const heroEvents = [...new Map([...(featured ? [featured] : []), ...allCricket].map(item => [item.id, item])).values()].slice(0, 8);
  const heroIndex = Math.max(0, heroEvents.findIndex(item => item.id === heroChoice));
  const heroEvent = heroEvents[heroIndex];
  const moreCricket = Array.from({ length: Math.min(3, Math.max(0, heroEvents.length - 1)) }, (_, i) => heroEvents[(heroIndex + i + 1) % heroEvents.length]);
  function moveHero(direction) {
    if (heroEvents.length > 1) setHeroChoice(heroEvents[(heroIndex + direction + heroEvents.length) % heroEvents.length].id);
  }

  return <main className={styles.page}>
    <header className={styles.hero}>
      <div className={styles.heroInner}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}><span className={styles.signal}/> YMCINEMA · LIVE TV</span>
          <h1>Live Cricket<span>.</span></h1>
          {heroEvent ? <div className={styles.heroEvent}>
            <EventInfo event={heroEvent}/>
          </div> : <div className={styles.heroEvent}><strong>{catalogLoading ? "Checking live cricket…" : catalogError ? "Listings unavailable" : "No cricket listings right now"}</strong></div>}
          <p>From the first ball to the final over. Explore live cricket, India matches, upcoming fixtures and more sports.</p>
          <div className={styles.heroActions}>
            {heroEvent && <button className="btn primary" type="button" disabled={busy} onClick={() => open(heroEvent)}><PlayIcon /> {heroEvent.status === "live" ? "Watch live" : "Watch options"}</button>}
            <button className={styles.secondary} type="button" disabled={catalogLoading} onClick={() => setRefresh(n => n + 1)}>{catalogLoading ? "Updating…" : "Refresh listings"}</button>
          </div>
          {heroEvents.length > 1 && <div className={styles.heroNavigation} aria-label="Featured cricket navigation">
            <span className={styles.heroCounter}>{String(heroIndex + 1).padStart(2, "0")} <span>/ {String(heroEvents.length).padStart(2, "0")}</span></span>
            <div className={styles.heroSegments}>
              {heroEvents.map((item, i) => <button key={item.id} type="button" aria-label={"Preview " + item.title} aria-pressed={heroIndex === i} className={heroIndex === i ? styles.segmentActive : styles.segment} onClick={() => setHeroChoice(item.id)} />)}
            </div>
            <button className={styles.heroArrow} type="button" aria-label="Previous featured cricket" onClick={() => moveHero(-1)}>‹</button>
            <button className={styles.heroArrow} type="button" aria-label="Next featured cricket" onClick={() => moveHero(1)}>›</button>
          </div>}
        </div>
        {moreCricket.length > 0 && <aside className={styles.heroPreview} aria-label="Explore more cricket">
          <span className={styles.previewLabel}>EXPLORE CRICKET</span>
          <div className={styles.previewRow}>
            {moreCricket.map(item => <button key={item.id} className={styles.previewCard} type="button" onClick={() => setHeroChoice(item.id)} aria-label={"Preview " + item.title}>
              <span className={styles.previewArt}><span className={item.status === "live" ? styles.liveBadge : styles.badge}>{statusNames[item.status] || "LISTED"}</span><PlayIcon size={22}/></span>
              <strong>{item.title}</strong>
            </button>)}
          </div>
        </aside>}
      </div>
    </header>

    {catalogError && <p className="test-stream-alert" role="alert">{catalogError}</p>}
    {catalog?.partial && <p className="test-stream-help" role="status">Some sports listings are temporarily unavailable. You can still watch the events shown.</p>}

    {event && <section ref={playerSection} className={styles.playerSection} aria-label="Live sports player">
      <div className={styles.sectionHeader}><div><span className={styles.eyebrow}>YMCINEMA · WATCH</span><h2>{event.title}</h2></div>
      <button className={styles.secondary} type="button" onClick={() => { stop(); setEvent(null); }}>Close player</button></div>
      <section className="test-stream-layout">
        <div className="test-stream-main">
          {active >= 0 && sources[active] ? <LiveVideo key={active} source={sources[active]} onFailure={fail} /> :
            <div className="test-stream-video-wrap"><div className="test-stream-idle">
              <span className="test-stream-idle-icon">▶</span><h2>{busy ? "Connecting…" : failed ? "Stream unavailable" : "Select a Watch option"}</h2>
              <p>{busy ? "Checking your access and retrieving fresh sources." : "Choose a source, then press Play on the video."}</p>
            </div></div>}
          {error && <p className="test-stream-alert" role="alert">{error} <a href="/account">My Account</a></p>}
          <div className={styles.playerActions}>
            <button className={styles.secondary} type="button" disabled={busy} onClick={() => open(event)}>Reconnect / fresh links</button>
            <button className={styles.secondary} type="button" onClick={stop}>Stop playback</button>
          </div>
        </div>
        <aside className="test-stream-aside">
          <div className="test-stream-sources-heading"><small>YMCINEMA LIVE</small><h2>Watch options</h2><p>Choose a stream, then tap Play. On iPhone or iPad use the native video controls.</p></div>
          <div className="test-stream-source-list">
            {sources.map((source, i) => <button key={i} type="button" className={"test-stream-source" + (i === active ? " is-selected" : "")} aria-pressed={i === active} disabled={busy} onClick={() => choose(i)}>
              <span className="test-stream-source-play">▶</span><span><strong>{source.label}</strong><small>{[source.quality, source.format].filter(Boolean).join(" · ")}</small></span><span className="test-stream-source-arrow">›</span>
            </button>)}
          </div>
          {!busy && !sources.length && <p className="test-stream-help">Reconnect to check for available streams.</p>}
        </aside>
      </section>
    </section>}

    {catalogLoading && !catalog && <p className="test-stream-help" role="status">Loading sports listings…</p>}
    {!catalogLoading && catalog && !hasEvents && <p className="test-stream-help">No events or channels are available right now. Check back later.</p>}
    {tabs.length > 1 && <nav className={styles.sportNav} aria-label="Filter Live TV by sport">
      {tabs.map(tab => <button key={tab.id} type="button" className={activeSport === tab.id ? styles.sportTabActive : styles.sportTab} aria-pressed={activeSport === tab.id} onClick={() => setSportFilter(tab.id)}>{tab.label}</button>)}
    </nav>}
    {visibleSections.map(group => <section key={group.id} className={styles.rail} aria-labelledby={"live-" + group.id}>
      <div className={styles.sectionHeader}><h2 id={"live-" + group.id}>{group.title}</h2><span>{group.events.length} available</span></div>
      <div className={styles.cards}>
        <CarouselRail label={group.title}>
        {group.events.map(item => <button className={styles.event} key={item.id} disabled={busy} type="button" onClick={() => open(item)}>
          <EventInfo event={item}/><span className={styles.watchLabel}><PlayIcon/> Watch options</span>
        </button>)}
        </CarouselRail>
      </div>
    </section>)}
  </main>;
}
