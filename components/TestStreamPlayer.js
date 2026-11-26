"use client";

import { useEffect, useRef, useState } from "react";

function trackName(track, index, kind) {
  const name = String(track?.name || track?.label || "").trim();
  const language = String(track?.lang || track?.language || "").trim();
  if (name && language && name.toLowerCase() !== language.toLowerCase()) return `${name} (${language})`;
  return name || language || `${kind} ${index + 1}`;
}

function audioTrackLabel(track, index) {
  const label = trackName(track, index, "Audio");
  return label === `Audio ${index + 1}` ? `Track ${index + 1}` : `Track ${index + 1} · ${label}`;
}

function clock(value) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  const minutes = Math.floor(value / 60) % 60;
  const hours = Math.floor(value / 3600);
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

export default function TestStreamPlayer({ id, type = "movie", seasons = [] }) {
  const videoRef = useRef(null);
  const playerRef = useRef(null);
  const hlsRef = useRef(null);
  const externalTrackRef = useRef(null);
  const [audioTracks, setAudioTracks] = useState([]);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [externalSubtitles, setExternalSubtitles] = useState([]);
  const [loadingSubtitles, setLoadingSubtitles] = useState(false);
  const [audioChoice, setAudioChoice] = useState("default");
  const [subtitleChoice, setSubtitleChoice] = useState("off");
  const [subtitleError, setSubtitleError] = useState("");
  const [menu, setMenu] = useState(null); // null | "root" | "audio" | "subtitles"
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [options, setOptions] = useState([]);
  const [selected, setSelected] = useState(-1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const initialSeason = seasons.find(s => s.number === 1) ?? seasons.find(s => s.number > 0) ?? seasons[0];
  const [season, setSeason] = useState(initialSeason?.number ?? 1);
  const [episode, setEpisode] = useState(1);
  const activeSeason = seasons.find(s => s.number === season);
  const episodeCount = Math.max(1, activeSeason?.count || 1);

  const subtitleQuery = new URLSearchParams({ type, id: String(id), season: String(season), episode: String(episode) }).toString();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setMessage(""); setOptions([]); setSelected(-1);
    const query = new URLSearchParams({ type, id: String(id) });
    if (type === "tv") { query.set("season", String(season)); query.set("episode", String(episode)); }
    fetch(`/api/test-stream?${query.toString()}`, { signal: controller.signal, cache: "no-store" })
      .then(async r => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Unable to retrieve streams");
        setOptions(data.streams || []);
      })
      .catch(err => { if (err.name !== "AbortError") setError(err.message || "Unable to load sources"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, type, season, episode]);

  // A separate Stremio subtitle add-on may provide English subtitles even if
  // the streaming URL does not expose embedded browser-readable text tracks.
  useEffect(() => {
    if (selected < 0) { setExternalSubtitles([]); return; }
    const controller = new AbortController();
    setLoadingSubtitles(true);
    setExternalSubtitles([]);
    fetch(`/api/test-subtitles?${subtitleQuery}`, { signal: controller.signal, cache: "no-store" })
      .then(r => r.ok ? r.json() : { subtitles: [] })
      .then(data => { if (!controller.signal.aborted) setExternalSubtitles(Array.isArray(data.subtitles) ? data.subtitles : []); })
      .catch(() => { if (!controller.signal.aborted) setExternalSubtitles([]); })
      .finally(() => { if (!controller.signal.aborted) setLoadingSubtitles(false); });
    return () => controller.abort();
  }, [selected, subtitleQuery]);

  useEffect(() => {
    const onFullScreen = () => setFullscreen(document.fullscreenElement === playerRef.current);
    document.addEventListener("fullscreenchange", onFullScreen);
    return () => document.removeEventListener("fullscreenchange", onFullScreen);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const video = videoRef.current;
    if (!video || selected < 0 || !options[selected]) return;
    const item = options[selected];
    setMessage(""); setError(""); setSubtitleError(""); setMenu(null);
    setPlaying(false); setCurrentTime(0); setDuration(0);
    video.pause(); video.removeAttribute("src"); video.load();
    if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    if (externalTrackRef.current) {
      externalTrackRef.current.track.mode = "disabled";
      externalTrackRef.current.remove();
      externalTrackRef.current = null;
    }
    setAudioTracks([]); setSubtitleTracks([]);
    setAudioChoice("default"); setSubtitleChoice("off");

    function syncTracks() {
      if (cancelled) return;
      const hls = hlsRef.current;
      const hlsAudio = hls?.audioTracks || [];
      const hlsSubtitles = hls?.subtitleTracks || [];
      if (hlsAudio.length) {
        setAudioTracks(hlsAudio.map((track, index) => ({ key: `hls:${index}`, label: audioTrackLabel(track, index) })));
        setAudioChoice(hls.audioTrack >= 0 ? `hls:${hls.audioTrack}` : `hls:0`);
      } else {
        const tracks = video.audioTracks;
        const list = Array.from({ length: tracks?.length || 0 }, (_, index) => ({ key: `native:${index}`, label: audioTrackLabel(tracks[index], index) }));
        setAudioTracks(list);
        setAudioChoice(list.length ? `native:${Array.from({ length: tracks.length }, (_, i) => i).find(i => tracks[i].enabled) ?? 0}` : "default");
      }
      if (hlsSubtitles.length) {
        setSubtitleTracks(hlsSubtitles.map((track, index) => ({ key: `hls:${index}`, label: trackName(track, index, "Subtitle") })));
        setSubtitleChoice(previous => previous.startsWith("external:") ? previous : hls.subtitleTrack >= 0 && hls.subtitleDisplay ? `hls:${hls.subtitleTrack}` : "off");
      } else {
        const tracks = video.textTracks;
        const list = [];
        for (let index = 0; index < (tracks?.length || 0); index++) {
          const track = tracks[index];
          if ((track.kind === "subtitles" || track.kind === "captions") && track !== externalTrackRef.current?.track) {
            list.push({ key: `native:${index}`, label: trackName(track, list.length, "Subtitle") });
          }
        }
        setSubtitleTracks(list);
        const active = list.find(item => tracks[Number(item.key.split(":")[1])].mode === "showing");
        setSubtitleChoice(previous => previous.startsWith("external:") ? previous : active?.key || "off");
      }
    }

    const trackEvents = ["loadedmetadata", "loadeddata"];
    trackEvents.forEach(event => video.addEventListener(event, syncTracks));
    const nativeAudio = video.audioTracks;
    const nativeText = video.textTracks;
    nativeAudio?.addEventListener?.("addtrack", syncTracks);
    nativeAudio?.addEventListener?.("removetrack", syncTracks);
    nativeAudio?.addEventListener?.("change", syncTracks);
    nativeText?.addEventListener?.("addtrack", syncTracks);
    nativeText?.addEventListener?.("removetrack", syncTracks);
    nativeText?.addEventListener?.("change", syncTracks);

    async function load() {
      try {
        const isHls = item.format === "HLS" || /\.m3u8(?:[?#]|$)/i.test(item.url);
        if (isHls && video.canPlayType("application/vnd.apple.mpegurl")) {
          video.src = item.url;
        } else if (isHls) {
          const { default: Hls } = await import("hls.js");
          if (cancelled) return;
          if (!Hls.isSupported()) { setError("HLS playback is not supported in this browser."); return; }
          const hls = new Hls({ enableWorker: true });
          hlsRef.current = hls;
          [Hls.Events.MANIFEST_PARSED, Hls.Events.AUDIO_TRACKS_UPDATED,
            Hls.Events.AUDIO_TRACK_SWITCHED, Hls.Events.SUBTITLE_TRACKS_UPDATED,
            Hls.Events.SUBTITLE_TRACK_SWITCH].filter(Boolean).forEach(event => hls.on(event, syncTracks));
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !cancelled) setError("Unable to play this stream. The source may block browser access or use unsupported codecs.");
          });
          hls.loadSource(item.url);
          hls.attachMedia(video);
        } else {
          video.src = item.url;
        }
      } catch {
        if (!cancelled) setError("Couldn't initialize this browser player.");
      }
    }
    load();
    return () => {
      cancelled = true;
      trackEvents.forEach(event => video.removeEventListener(event, syncTracks));
      nativeAudio?.removeEventListener?.("addtrack", syncTracks);
      nativeAudio?.removeEventListener?.("removetrack", syncTracks);
      nativeAudio?.removeEventListener?.("change", syncTracks);
      nativeText?.removeEventListener?.("addtrack", syncTracks);
      nativeText?.removeEventListener?.("removetrack", syncTracks);
      nativeText?.removeEventListener?.("change", syncTracks);
      if (externalTrackRef.current) {
        externalTrackRef.current.track.mode = "disabled";
        externalTrackRef.current.remove(); externalTrackRef.current = null;
      }
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      video.pause(); video.removeAttribute("src"); video.load();
    };
  }, [selected, options]);

  function chooseAudio(value) {
    if (value === "default") { setAudioChoice("default"); setMenu(null); return; }
    const video = videoRef.current;
    const [kind, indexText] = value.split(":");
    const index = Number(indexText);
    try {
      if (kind === "hls" && hlsRef.current && index >= 0 && index < hlsRef.current.audioTracks.length) {
        hlsRef.current.audioTrack = index;
      } else if (kind === "native" && video?.audioTracks && index >= 0 && index < video.audioTracks.length) {
        for (let i = 0; i < video.audioTracks.length; i++) video.audioTracks[i].enabled = i === index;
      } else return;
      setAudioChoice(value); setMenu(null);
    } catch { /* Keep existing playable track. */ }
  }

  function clearExternalTrack() {
    if (externalTrackRef.current) {
      externalTrackRef.current.track.mode = "disabled";
      externalTrackRef.current.remove();
      externalTrackRef.current = null;
    }
  }

  function chooseSubtitle(value) {
    const video = videoRef.current;
    if (!video) return;
    setSubtitleError("");
    const [kind, indexText] = value.split(":");
    const index = Number(indexText);
    try {
      clearExternalTrack();
      if (hlsRef.current?.subtitleTracks?.length) {
        hlsRef.current.subtitleTrack = kind === "hls" ? index : -1;
        hlsRef.current.subtitleDisplay = kind === "hls";
      }
      // Switch off any native cues when using the add-on fallback or HLS.
      if (kind !== "hls" && video.textTracks) {
        for (let i = 0; i < video.textTracks.length; i++) {
          const track = video.textTracks[i];
          if (track.kind === "subtitles" || track.kind === "captions") {
            track.mode = kind === "native" && i === index ? "showing" : "disabled";
          }
        }
      }
      if (kind === "external") {
        const item = externalSubtitles.find(subtitle => subtitle.index === index);
        if (!item) return;
        const el = document.createElement("track");
        el.kind = "subtitles";
        el.label = item.label;
        el.srclang = ({ eng: "en", hin: "hi", spa: "es", por: "pt", fre: "fr", fra: "fr", ger: "de", deu: "de", jpn: "ja", kor: "ko" })[item.lang] || item.lang || "und";
        el.src = `/api/test-subtitles?${subtitleQuery}&track=${index}`;
        el.default = true;
        el.addEventListener("load", () => { if (externalTrackRef.current === el) el.track.mode = "showing"; });
        el.addEventListener("error", () => {
          if (externalTrackRef.current === el) setSubtitleError("This subtitle file could not load. Try another English track.");
        });
        externalTrackRef.current = el;
        video.appendChild(el);
        el.track.mode = "showing";
      }
      setSubtitleChoice(value); setMenu(null);
    } catch {
      setSubtitleError("This browser could not switch that subtitle track.");
    }
  }

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => setError("Playback could not start. Try another Watch option."));
    else video.pause();
  }

  function seek(value) {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Number(value);
    setCurrentTime(video.currentTime);
  }

  function changeVolume(value) {
    const video = videoRef.current;
    if (!video) return;
    const next = Number(value);
    video.volume = next;
    video.muted = next === 0;
    setVolume(next); setMuted(next === 0);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (playerRef.current?.requestFullscreen) await playerRef.current.requestFullscreen();
      else if (videoRef.current?.webkitEnterFullscreen) videoRef.current.webkitEnterFullscreen(); // Older iOS fallback
    } catch { /* Fullscreen is restricted on some mobile browsers. */ }
  }

  function onVideoError() {
    if (selected >= 0) setError("This stream isn't browser-compatible, can't be reached, or doesn't allow playback here. Try another Watch option.");
  }

  return (
    <section className="test-stream-layout" aria-label="More streaming options">
      <div className="test-stream-main">
        <div className="test-stream-video-wrap ym-player" ref={playerRef}>
          {selected < 0 && (
            <div className="test-stream-idle"><span className="test-stream-idle-icon">▶</span><h2>Choose a stream</h2><p>Select a Watch option to start watching.</p></div>
          )}
          <video
            ref={videoRef} className={selected < 0 ? "test-stream-video-hidden" : "test-stream-video"}
            playsInline preload="metadata" onError={onVideoError} aria-label="YMCINEMA video player"
            onClick={() => { if (selected >= 0) togglePlayback(); }}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
            onDurationChange={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
            onVolumeChange={event => { setVolume(event.currentTarget.volume); setMuted(event.currentTarget.muted); }}
          />
          {selected >= 0 && (
            <>
              <div className="ym-player-shade" aria-hidden="true" />
              {menu && (
                <div className="ym-player-settings" role="group" aria-label="Player settings">
                  <div className="ym-player-menu-title">
                    {menu !== "root" && <button type="button" onClick={() => setMenu("root")} aria-label="Back to player settings">‹</button>}
                    <strong>{menu === "root" ? "Playback settings" : menu === "audio" ? "Audio" : "Subtitles"}</strong>
                    <button type="button" onClick={() => setMenu(null)} aria-label="Close settings">×</button>
                  </div>
                  {menu === "root" && (
                    <>
                      <button className="ym-player-menu-item" type="button" onClick={() => setMenu("audio")}>
                        <span>Audio <small>{audioTracks.find(track => track.key === audioChoice)?.label || "Default"}</small></span><b>›</b>
                      </button>
                      <button className="ym-player-menu-item" type="button" onClick={() => setMenu("subtitles")}>
                        <span>Subtitles <small>{subtitleChoice === "off" ? "Off" : subtitleTracks.find(track => track.key === subtitleChoice)?.label || externalSubtitles.find(track => `external:${track.index}` === subtitleChoice)?.label || "On"}</small></span><b>›</b>
                      </button>
                    </>
                  )}
                  {menu === "audio" && (
                    <>
                      {!audioTracks.length && <button className="ym-player-menu-item is-active" type="button" onClick={() => chooseAudio("default")}><span>Track 1 (Default)</span><b>✓</b></button>}
                      {audioTracks.map(track => (
                        <button className={`ym-player-menu-item ${audioChoice === track.key ? "is-active" : ""}`} type="button" key={track.key} onClick={() => chooseAudio(track.key)}><span>{track.label}</span><b>{audioChoice === track.key ? "✓" : ""}</b></button>
                      ))}
                    </>
                  )}
                  {menu === "subtitles" && (
                    <>
                      <button className={`ym-player-menu-item ${subtitleChoice === "off" ? "is-active" : ""}`} type="button" onClick={() => chooseSubtitle("off")}><span>Off</span><b>{subtitleChoice === "off" ? "✓" : ""}</b></button>
                      {subtitleTracks.map(track => (
                        <button className={`ym-player-menu-item ${subtitleChoice === track.key ? "is-active" : ""}`} type="button" key={track.key} onClick={() => chooseSubtitle(track.key)}><span>{track.label}</span><b>{subtitleChoice === track.key ? "✓" : ""}</b></button>
                      ))}
                      {externalSubtitles.length > 0 && <div className="ym-player-menu-heading">Additional subtitles</div>}
                      {externalSubtitles.map(track => (
                        <button className={`ym-player-menu-item ${subtitleChoice === `external:${track.index}` ? "is-active" : ""}`} type="button" key={track.index} onClick={() => chooseSubtitle(`external:${track.index}`)}><span>{track.label}</span><b>{subtitleChoice === `external:${track.index}` ? "✓" : ""}</b></button>
                      ))}
                      {!subtitleTracks.length && !externalSubtitles.length && <p className="ym-player-menu-note">{loadingSubtitles ? "Looking for subtitles…" : "No selectable subtitles found for this title."}</p>}
                    </>
                  )}
                </div>
              )}
              <div className="ym-player-controls" aria-label="Video controls">
                <button type="button" className="ym-player-icon" onClick={togglePlayback} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
                <span className="ym-player-clock">{clock(currentTime)} <span>/ {clock(duration)}</span></span>
                <input className="ym-player-progress" type="range" aria-label="Seek video" min="0" max={duration || 1} step="0.1" value={Math.min(currentTime, duration || 1)} onChange={event => seek(event.target.value)} disabled={!duration} />
                <button type="button" className="ym-player-icon" onClick={() => { const video = videoRef.current; if (video) { video.muted = !video.muted; setMuted(video.muted); } }} aria-label={muted ? "Unmute" : "Mute"}>{muted || !volume ? "🔇" : "🔊"}</button>
                <input className="ym-player-volume" type="range" aria-label="Volume" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={event => changeVolume(event.target.value)} />
                <button type="button" className={`ym-player-icon ${menu ? "is-active" : ""}`} onClick={() => setMenu(menu ? null : "root")} aria-label="Audio and subtitles settings" aria-expanded={Boolean(menu)}>⚙</button>
                <button type="button" className="ym-player-icon" onClick={toggleFullscreen} aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}>{fullscreen ? "⤡" : "⛶"}</button>
              </div>
            </>
          )}
        </div>
        {subtitleError && <p className="test-stream-alert" role="alert">{subtitleError}</p>}
        {error && <p className="test-stream-alert" role="alert">{error}</p>}
        {message && !error && <p className="test-stream-help">{message}</p>}
      </div>
      <aside className="test-stream-aside">
        <div className="test-stream-sources-heading"><small>YMCINEMA</small><h2>Available streams</h2><p>Select a Watch option.</p></div>
        {type === "tv" && seasons.length > 0 && (
          <div className="more-streams-episode-picker" aria-label="Select season and episode">
            <label>Season
              <select value={season} onChange={event => { setSeason(Number(event.target.value)); setEpisode(1); }}>
                {seasons.map(item => <option key={item.number} value={item.number}>{item.name}</option>)}
              </select>
            </label>
            <label>Episode
              <select value={episode} onChange={event => setEpisode(Number(event.target.value))}>
                {Array.from({ length: episodeCount }, (_, index) => <option key={index + 1} value={index + 1}>Episode {index + 1}</option>)}
              </select>
            </label>
          </div>
        )}
        {type === "tv" && seasons.length === 0 && <p className="test-stream-help">Episodes are not available for this series.</p>}
        {loading && <p className="test-stream-help">Loading streams…</p>}
        {!loading && !options.length && !error && <p className="test-stream-help">No streams available for this selection.</p>}
        <div className="test-stream-source-list">
          {options.map((item, i) => <button type="button" key={`${i}-${item.url}`} onClick={() => setSelected(i)} className={`test-stream-source ${selected === i ? "is-selected" : ""}`} aria-pressed={selected === i}>
            <span className="test-stream-source-play">▶</span>
            <span><strong>{item.label}</strong><small>{item.quality} · {item.format}</small></span>
            <span className="test-stream-source-arrow">›</span>
          </button>)}
        </div>
      </aside>
    </section>
  );
}
