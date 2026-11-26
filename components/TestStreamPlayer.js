"use client";

import { useEffect, useRef, useState } from "react";

function trackName(track, index, kind) {
  const name = String(track?.name || track?.label || "").trim();
  const language = String(track?.lang || track?.language || "").trim();
  if (name && language && name.toLowerCase() !== language.toLowerCase()) return `${name} (${language})`;
  return name || language || `${kind} ${index + 1}`;
}

export default function TestStreamPlayer({ id, type = "movie", seasons = [] }) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const syncTracksRef = useRef(null);
  const [audioTracks, setAudioTracks] = useState([]);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [audioChoice, setAudioChoice] = useState("none");
  const [subtitleChoice, setSubtitleChoice] = useState("off");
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
        if (!(data.streams || []).length) setMessage("");
      })
      .catch(err => { if (err.name !== "AbortError") setError(err.message || "Unable to load sources"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, type, season, episode]);

  useEffect(() => {
    let cancelled = false;
    const video = videoRef.current;
    if (!video || selected < 0 || !options[selected]) return;
    const item = options[selected];
    setMessage(""); setError("");
    video.pause(); video.removeAttribute("src"); video.load();
    if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    setAudioTracks([]); setSubtitleTracks([]);
    setAudioChoice("none"); setSubtitleChoice("off");

    // Observe tracks exposed by native Safari and by hls.js (Chrome/Brave/Edge).
    // No playback initialization or codec behavior changes are made here.
    function syncTracks() {
      if (cancelled) return;
      const hls = hlsRef.current;
      const hlsAudio = hls?.audioTracks || [];
      const hlsSubtitles = hls?.subtitleTracks || [];
      if (hlsAudio.length) {
        setAudioTracks(hlsAudio.map((track, index) => ({ key: `hls:${index}`, label: trackName(track, index, "Audio") })));
        setAudioChoice(hls.audioTrack >= 0 ? `hls:${hls.audioTrack}` : `hls:0`);
      } else {
        const nativeAudio = video.audioTracks;
        const choices = Array.from({ length: nativeAudio?.length || 0 }, (_, index) => ({
          key: `native:${index}`, label: trackName(nativeAudio[index], index, "Audio"),
        }));
        setAudioTracks(choices);
        setAudioChoice(choices.length ? `native:${Array.from({ length: nativeAudio.length }, (_, i) => i).find(i => nativeAudio[i].enabled) ?? 0}` : "none");
      }
      if (hlsSubtitles.length) {
        setSubtitleTracks(hlsSubtitles.map((track, index) => ({ key: `hls:${index}`, label: trackName(track, index, "Subtitle") })));
        setSubtitleChoice(hls.subtitleTrack >= 0 ? `hls:${hls.subtitleTrack}` : "off");
      } else {
        const nativeText = video.textTracks;
        const choices = [];
        for (let index = 0; index < (nativeText?.length || 0); index++) {
          const track = nativeText[index];
          if (track.kind === "subtitles" || track.kind === "captions") {
            choices.push({ key: `native:${index}`, label: trackName(track, choices.length, "Subtitle") });
          }
        }
        setSubtitleTracks(choices);
        const active = choices.find(item => nativeText[Number(item.key.split(":")[1])].mode === "showing");
        setSubtitleChoice(active?.key || "off");
      }
    }
    syncTracksRef.current = syncTracks;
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
            if (data.fatal) setError("Unable to play this stream. The source may block browser access or use unsupported codecs.");
          });
          hls.loadSource(item.url);
          hls.attachMedia(video);
        } else {
          video.src = item.url;
        }
        setMessage("");
      } catch {
        if (!cancelled) setError("Couldn't initialize this browser player.");
      }
    }
    load();
    return () => {
      cancelled = true;
      if (syncTracksRef.current === syncTracks) syncTracksRef.current = null;
      trackEvents.forEach(event => video.removeEventListener(event, syncTracks));
      nativeAudio?.removeEventListener?.("addtrack", syncTracks);
      nativeAudio?.removeEventListener?.("removetrack", syncTracks);
      nativeAudio?.removeEventListener?.("change", syncTracks);
      nativeText?.removeEventListener?.("addtrack", syncTracks);
      nativeText?.removeEventListener?.("removetrack", syncTracks);
      nativeText?.removeEventListener?.("change", syncTracks);
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
      video.pause(); video.removeAttribute("src"); video.load();
    };
  }, [selected, options]);

  function chooseAudio(value) {
    const video = videoRef.current;
    const [kind, indexText] = value.split(":");
    const index = Number(indexText);
    try {
      if (kind === "hls" && hlsRef.current && index >= 0 && index < hlsRef.current.audioTracks.length) {
        hlsRef.current.audioTrack = index;
      } else if (kind === "native" && video?.audioTracks && index >= 0 && index < video.audioTracks.length) {
        for (let i = 0; i < video.audioTracks.length; i++) video.audioTracks[i].enabled = i === index;
      } else return;
      setAudioChoice(value);
    } catch { /* Keep the browser's working audio track if switching is unsupported. */ }
  }

  function chooseSubtitle(value) {
    const video = videoRef.current;
    const [kind, indexText] = value.split(":");
    const index = Number(indexText);
    try {
      if (hlsRef.current?.subtitleTracks?.length) {
        hlsRef.current.subtitleTrack = value === "off" ? -1 : kind === "hls" ? index : -1;
        hlsRef.current.subtitleDisplay = value !== "off";
      } else if (video?.textTracks) {
        for (let i = 0; i < video.textTracks.length; i++) {
          const track = video.textTracks[i];
          if (track.kind === "subtitles" || track.kind === "captions") {
            track.mode = value !== "off" && kind === "native" && i === index ? "showing" : "disabled";
          }
        }
      }
      setSubtitleChoice(value);
    } catch { /* Keep playback running if a browser rejects the requested track. */ }
  }

  function onVideoError() {
    if (selected >= 0) setError("This stream isn't browser-compatible, can't be reached, or doesn't allow playback here. Try another Watch option.");
  }

  return (
    <section className="test-stream-layout" aria-label="More streaming options">
      <div className="test-stream-main">
        <div className="test-stream-video-wrap">
          {selected < 0 ? (
            <div className="test-stream-idle"><span className="test-stream-idle-icon">▶</span><h2>Choose a stream</h2><p>Select a Watch option to start watching.</p></div>
          ) : null}
          <video ref={videoRef} className={selected < 0 ? "test-stream-video-hidden" : "test-stream-video"} controls playsInline preload="metadata" onError={onVideoError} aria-label="YMCINEMA video player" />
        </div>
        {selected >= 0 && (
          <div className="more-streams-track-controls" aria-label="Playback languages and captions">
            <label htmlFor="more-streams-audio">Audio
              <select id="more-streams-audio" value={audioTracks.some(track => track.key === audioChoice) ? audioChoice : "none"} onChange={event => chooseAudio(event.target.value)} disabled={!audioTracks.length}>
                {!audioTracks.length && <option value="none">Default audio</option>}
                {audioTracks.map(track => <option key={track.key} value={track.key}>{track.label}</option>)}
              </select>
            </label>
            <label htmlFor="more-streams-subtitles">Subtitles
              <select id="more-streams-subtitles" value={subtitleTracks.some(track => track.key === subtitleChoice) ? subtitleChoice : "off"} onChange={event => chooseSubtitle(event.target.value)} disabled={!subtitleTracks.length}>
                <option value="off">Off</option>
                {subtitleTracks.map(track => <option key={track.key} value={track.key}>{track.label}</option>)}
              </select>
            </label>
          </div>
        )}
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
