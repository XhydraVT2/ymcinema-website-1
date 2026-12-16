"use client";

import { useEffect, useRef, useState } from "react";
import YmCastPreview from "./YmCastPreview";
import { useYmPlaybackGate } from "../lib/ym-auth/useYmPlaybackGate";
import { prefersNativeHls, playbackDiagnostic } from "../lib/live-tv-playback.mjs";
import { smartCandidateOrder, priorityStartupOrder, createSmartRun, nextSmartIndex, SMART_STARTUP_MS, episodeSelection } from "../lib/hdhub-smart.mjs";

function trackName(track, index, kind) {
  const name = String(track?.name || track?.label || "").trim();
  const language = String(track?.lang || track?.language || "").trim();

  if (name && language && name.toLowerCase() !== language.toLowerCase()) {
    return `${name} (${language})`;
  }

  return name || language || `${kind} ${index + 1}`;
}

function audioTrackLabel(track, index) {
  const label = trackName(track, index, "Audio");
  return label === `Audio ${index + 1}`
    ? `Track ${index + 1}`
    : `Track ${index + 1} · ${label}`;
}

function clock(value) {
  if (!Number.isFinite(value) || value < 0) return "0:00";

  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  const minutes = Math.floor(value / 60) % 60;
  const hours = Math.floor(value / 3600);

  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

function usesApplePlayback() {
  if (typeof navigator === "undefined") return false;

  const ua = navigator.userAgent || "";

  const ios =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const macSafari =
    /Macintosh/i.test(ua) &&
    /Safari/i.test(ua) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|FxiOS|Firefox/i.test(ua);

  return ios || macSafari;
}

function extractStreams(data) {
  if (Array.isArray(data)) return data;

  const candidates = [
    data?.streams,
    data?.results,
    data?.data?.streams,
    data?.data?.results,
    data?.data,
    data?.stream,
  ];

  return candidates.find(Array.isArray) || [];
}

function PlayerIcon({ name, size = 24 }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };

  const paths = {
    play: <path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none" />,
    pause: (
      <>
        <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
        <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
      </>
    ),
    back: (
      <>
        <path d="M3 9a9 9 0 1 1 1.3 7" />
        <path d="M3 3v6h6" />
      </>
    ),
    forward: (
      <>
        <path d="M21 9a9 9 0 1 0-1.3 7" />
        <path d="M21 3v6h-6" />
      </>
    ),
    volume: (
      <>
        <path d="M11 5 6 9H3v6h3l5 4z" />
        <path d="M15 9a5 5 0 0 1 0 6" />
        <path d="M18 6a9 9 0 0 1 0 12" />
      </>
    ),
    mute: (
      <>
        <path d="M11 5 6 9H3v6h3l5 4z" />
        <path d="m16 9 5 6m0-6-5 6" />
      </>
    ),
    expand: (
      <>
        <path d="M8 3H3v5m0-5 6 6M16 3h5v5m0-5-6 6M8 21H3v-5m0 5 6-6m7 6h5v-5m0 5-6-6" />
      </>
    ),
    shrink: (
      <>
        <path d="M9 9H3m6 0V3M3 3l6 6m6 0h6m-6 0V3m6 0-6 6M9 15H3m6 0v6m-6 0 6-6m6 0h6m-6 0v6m6 0-6-6" />
      </>
    ),
    captions: (
      <>
        <rect x="2" y="4" width="20" height="15" rx="3" />
        <path d="M7 10h4m2 0h4M7 14h4m2 0h4" />
      </>
    ),
    arrow: <path d="m9 18 6-6-6-6" />,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="M5 5 19 19M19 5 5 19" />,
    chevronLeft: <path d="m15 18-6-6 6-6" />,
  };

  return <svg {...common}>{paths[name] || null}</svg>;
}

export default function TestStreamPlayer({
  id,
  type = "movie",
  seasons = [],
  sourceEndpoint = "/api/test-stream",
  castingPreview = false,
  hdhubTrial = false,
  trialProvider = "hdhub",
  trialProviderLabel = "HDHub",
  trialProviderChoices = [],
  initialSeasonNumber = null,
  initialEpisodeNumber = null,
  fallbackEnabled = true,
  qualityFirst = false,
  preferHdHub = false,
  safariMkvTrial = false,
}) {
  const videoRef = useRef(null);
  const smartRunRef = useRef(null);
  const autoAttemptRef = useRef(false);
  const trialFailureRef = useRef(null);
  const requestGeneration = useRef(0);
  const [checkingSmart, setCheckingSmart] = useState(false);
  const [smartStatus, setSmartStatus] = useState("");

  const playbackGate = useYmPlaybackGate(() => {
    videoRef.current?.pause();
    smartRunRef.current = null;
    requestGeneration.current++;
    setCheckingSmart(false);
    setSmartStatus("");
    setSelected(-1);
    setError(
      "Your viewing session expired or your device was revoked. Open My Account to restore access."
    );
  });

  const playerRef = useRef(null);
  const hlsRef = useRef(null);
  const externalTrackRef = useRef(null);
  const hideControlsTimer = useRef(null);
  const skipToastTimer = useRef(null);
  const seekGestureRef = useRef(false);
  const lastPointerRef = useRef(null);

  const [audioTracks, setAudioTracks] = useState([]);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [externalSubtitles, setExternalSubtitles] = useState([]);
  const [loadingSubtitles, setLoadingSubtitles] = useState(false);
  const [audioChoice, setAudioChoice] = useState("default");
  const [subtitleChoice, setSubtitleChoice] = useState("off");
  const [subtitleError, setSubtitleError] = useState("");
  const [menu, setMenu] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekPreview, setSeekPreview] = useState(null);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [skipToast, setSkipToast] = useState("");
  const [options, setOptions] = useState([]);
  const [hlsTest, setHlsTest] = useState(null);
  const [selected, setSelected] = useState(-1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [applePlayback, setApplePlayback] = useState(false);
  const [nativePlayer, setNativePlayer] = useState(false);

  useEffect(() => {
    setApplePlayback(usesApplePlayback());
  }, []);

  const initialSelection = episodeSelection(seasons, initialSeasonNumber, initialEpisodeNumber);

  const [season, setSeason] = useState(initialSelection.season);
  const [episode, setEpisode] = useState(initialSelection.episode);

  const activeSeason = seasons.find((s) => s.number === season);
  const episodeCount = Math.max(1, activeSeason?.count || 1);

  const subtitleQuery = new URLSearchParams({
    type,
    id: String(id),
    season: String(season),
    episode: String(episode),
  }).toString();

  useEffect(() => {
    const controller = new AbortController();

    if (hdhubTrial) {
      requestGeneration.current++;
      smartRunRef.current = null;
      autoAttemptRef.current = false;
      trialFailureRef.current = null;
      playbackGate.end();
      setCheckingSmart(false);
      setSmartStatus("");
    }
    setLoading(true);
    setError("");
    setMessage("");
    setOptions([]);
    setHlsTest(null);
    setSelected(-1);

    const query = new URLSearchParams({
      type,
      id: String(id),
    });

    if (type === "tv") {
      query.set("season", String(season));
      query.set("episode", String(episode));
    }

    if (hdhubTrial && trialProvider !== "hdhub") query.set("provider", trialProvider);
    const requestUrl = `${sourceEndpoint}?${query.toString()}`;

    console.log("[YMCINEMA Streams] Request:", requestUrl);

    fetch(requestUrl, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const responseText = await response.text();

        let data;

        try {
          data = JSON.parse(responseText);
        } catch {
          throw new Error(
            `The streams API returned invalid JSON. HTTP ${response.status}.`
          );
        }

        console.log("[YMCINEMA Streams] HTTP:", response.status);
        if (!hdhubTrial) console.log("[YMCINEMA Streams] Response:", data);

        if (!response.ok) {
          throw new Error(
            data?.error ||
              data?.note ||
              `Unable to retrieve streams. HTTP ${response.status}.`
          );
        }

        if (!controller.signal.aborted && sourceEndpoint === "/api/apple-streams" && type === "movie") {
          setHlsTest(data?.hlsTest || null);
        }
        const streams = extractStreams(data);

        // Friendly empty state for ALL stream sources.
        // Never expose API diagnostics when no streams are found.
        if (!streams.length) {
          console.log(
            "[YMCINEMA Streams] No streams available for this selection."
          );
          return [];
        }

        return streams;
      })
      .then((streams) => {
        if (controller.signal.aborted) return;

        const seen = new Set();

        const unique = streams.filter((stream) => {
          const url = String(stream?.url || "").trim();

          if (!url || seen.has(url)) return false;

          seen.add(url);
          return true;
        });

        setOptions(unique);

        if (!unique.length && streams.length > 0) {
          setMessage(
            "The API returned stream entries, but none contained a usable URL."
          );
        }
      })
      .catch((err) => {
        if (
          err.name !== "AbortError" &&
          !controller.signal.aborted
        ) {
          if (!hdhubTrial) console.error("[YMCINEMA Streams] Loading failed:", err);
          setError(err.message || "Unable to load sources");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (hdhubTrial) {
        requestGeneration.current++;
        smartRunRef.current = null;
      }
    };
  }, [id, type, season, episode, sourceEndpoint, hdhubTrial, trialProvider]);

  async function beginSmartPlay() {
    if (!hdhubTrial || checkingSmart || loading || selected >= 0) return;
    const ranked = smartCandidateOrder(options, applePlayback || trialProvider === "apple-auto", trialProvider === "apple-auto", qualityFirst, preferHdHub);
    const order = preferHdHub ? priorityStartupOrder(ranked,options) : ranked;
    if (!order.length) {
      setSmartStatus(applePlayback ? `No browser-compatible ${trialProviderLabel} candidates. Choose another compatible file if available.` : `No playable ${trialProviderLabel} candidates.`);
      return;
    }
    autoAttemptRef.current = true;
    const generation = requestGeneration.current;
    setError("");
    setCheckingSmart(true);
    setSmartStatus("Checking viewing access…");
    const run = createSmartRun(order, Date.now(), preferHdHub);
    smartRunRef.current = run;
    const permission = await playbackGate.begin();
    if (generation !== requestGeneration.current || smartRunRef.current !== run) return;
    setCheckingSmart(false);
    if (!permission.ok) {
      smartRunRef.current = null;
      setSmartStatus("");
      setError(permission.error);
      return;
    }
    // The startup budget starts after authorization, not during account checks.
    const readyRun = createSmartRun(order, Date.now(), preferHdHub);
    readyRun.pending = false;
    smartRunRef.current = readyRun;
    setSmartStatus(preferHdHub && options[readyRun.index]?.preferred ? "Trying the best HDHub source…" : "Trying the best compatible source…");
    setSelected(readyRun.index);
  }

  useEffect(() => {
    if (hdhubTrial && !loading && options.length && selected < 0 && !autoAttemptRef.current) {
      autoAttemptRef.current = true;
      void beginSmartPlay();
    }
  }, [hdhubTrial, loading, options, applePlayback, selected]);

  function restartSmartPlay() {
    if (loading || checkingSmart || !options.length) return;
    if (selected < 0) {
      void beginSmartPlay();
      return;
    }
    // Stop the old attempt first; the automatic effect starts a fresh run
    // only after the selected player's cleanup has completed.
    smartRunRef.current = null;
    trialFailureRef.current = null;
    autoAttemptRef.current = false;
    setSmartStatus("");
    setError("");
    setSelected(-1);
  }

  function onTrialFailure(reason, index) {
    const run = smartRunRef.current;
    const next = nextSmartIndex(run,index);
    if (next !== null) {
      setError("");
      setSmartStatus(preferHdHub && !options[next]?.preferred ? "Trying a backup source…" : "Trying another compatible source…");
      setSelected(next);
      return;
    }
    smartRunRef.current = null;
    setSmartStatus("");
    setSelected(-1);
    setError(reason + " Try another Watch option or return to Original Play.");
    playbackGate.end();
  }

  useEffect(() => {
    if (selected < 0) {
      setExternalSubtitles([]);
      return;
    }

    const controller = new AbortController();

    setLoadingSubtitles(true);
    setExternalSubtitles([]);

    fetch(`/api/test-subtitles?${subtitleQuery}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : { subtitles: [] }))
      .then((data) => {
        if (!controller.signal.aborted) {
          setExternalSubtitles(
            Array.isArray(data.subtitles) ? data.subtitles : []
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setExternalSubtitles([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingSubtitles(false);
        }
      });

    return () => controller.abort();
  }, [selected, subtitleQuery]);

  useEffect(() => {
    const video = videoRef.current;
    const tracks = video?.textTracks;

    if (!tracks) return;

    const observed = new Set();
    const positioned = new WeakSet();

    const isSubtitle = (track) =>
      track &&
      (track.kind === "subtitles" || track.kind === "captions");

    const positionCues = (track) => {
      if (!isSubtitle(track)) return;

      const cues = track.cues || track.activeCues;
      if (!cues) return;

      for (let index = 0; index < cues.length; index++) {
        const cue = cues[index];

        if (!cue || positioned.has(cue)) continue;
        if (!("line" in cue) || !("snapToLines" in cue)) continue;

        try {
          if (cue.snapToLines !== false) cue.snapToLines = false;
          if (cue.line !== 82) cue.line = 82;

          if ("lineAlign" in cue && cue.lineAlign !== "end") {
            cue.lineAlign = "end";
          }

          positioned.add(cue);
        } catch {
          // Keep the source's normal subtitle rendering.
        }
      }
    };

    const observe = (track) => {
      if (!isSubtitle(track) || observed.has(track)) return;

      observed.add(track);
      track.addEventListener?.("cuechange", onCueChange);
      positionCues(track);
    };

    function onCueChange(event) {
      positionCues(event.currentTarget);
    }

    const scan = () => {
      for (let index = 0; index < tracks.length; index++) {
        const track = tracks[index];
        observe(track);
        positionCues(track);
      }
    };

    const onAdded = (event) => {
      observe(event.track);
      positionCues(event.track);
    };

    tracks.addEventListener?.("addtrack", onAdded);
    tracks.addEventListener?.("change", scan);
    video.addEventListener("loadedmetadata", scan);

    scan();

    return () => {
      tracks.removeEventListener?.("addtrack", onAdded);
      tracks.removeEventListener?.("change", scan);
      video.removeEventListener("loadedmetadata", scan);

      observed.forEach((track) =>
        track.removeEventListener?.("cuechange", onCueChange)
      );
    };
  }, []);

  useEffect(() => {
    const onFullScreen = () =>
      setFullscreen(document.fullscreenElement === playerRef.current);

    document.addEventListener("fullscreenchange", onFullScreen);

    return () =>
      document.removeEventListener("fullscreenchange", onFullScreen);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const video = videoRef.current;

    if (!video || selected < 0 || !options[selected]) return;

    const item = options[selected];
    const useMkvTrial = safariMkvTrial && hdhubTrial && applePlayback && item.format === "MKV";
    let mkvSession = null;
    let lastMkvDiagnostic = "";

    let autoplayRequested = hdhubTrial || !applePlayback;
    let autoplayBlocked = false;
    let startupTimer = null;
    let failed = false;

    function failSource(reason) {
      if (cancelled || failed) return;

      failed = true;
      autoplayRequested = false;

      window.clearTimeout(startupTimer);
      mkvSession?.stop();
      video.pause();

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      video.removeAttribute("src");
      video.load();

      setPlaying(false);
      if (useMkvTrial && lastMkvDiagnostic && !reason.includes(lastMkvDiagnostic)) reason += " · " + lastMkvDiagnostic;
      if (hdhubTrial) onTrialFailure(reason, selected);
      else {
        setError(reason);
        playbackGate.end();
      }
    }

    let autoplayPending = false;

    function startSelectedStream() {
      if (
        cancelled ||
        !autoplayRequested ||
        autoplayPending ||
        !video.paused
      ) {
        return;
      }

      if (!video.src && !video.currentSrc) return;

      autoplayPending = true;

      try {
        const attempt = video.play();

        if (attempt?.then) {
          attempt
            .then(() => {
              autoplayPending = false;
              autoplayRequested = false;

              if (!cancelled) setMessage("");
            })
            .catch((err) => {
              autoplayPending = false;

              if (cancelled) return;

              if (err?.name === "NotAllowedError") {
                autoplayRequested = false;
                autoplayBlocked = true;
                if (hdhubTrial && video.readyState >= 2) {
                  window.clearTimeout(startupTimer);
                  setSmartStatus("");
                }

                setMessage(
                  "Your browser blocked automatic playback. Press Play to start."
                );
              }
            });
        } else {
          autoplayPending = false;
          autoplayRequested = false;
        }
      } catch (err) {
        autoplayPending = false;

        if (!cancelled && err?.name === "NotAllowedError") {
          autoplayRequested = false;
          autoplayBlocked = true;
          if (hdhubTrial && video.readyState >= 2) {
            window.clearTimeout(startupTimer);
            setSmartStatus("");
          }

          setMessage(
            "Your browser blocked automatic playback. Press Play to start."
          );
        }
      }
    }

    setMessage(
      applePlayback && !hdhubTrial
        ? "On Apple devices, tap Play after selecting a compatible stream."
        : ""
    );

    setError("");
    setSubtitleError("");
    setMenu(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setControlsVisible(true);

    seekGestureRef.current = false;
    setSeekPreview(null);
    setBufferedEnd(0);

    lastPointerRef.current = null;

    video.pause();
    video.removeAttribute("src");
    video.load();

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (externalTrackRef.current) {
      externalTrackRef.current.track.mode = "disabled";
      externalTrackRef.current.remove();
      externalTrackRef.current = null;
    }

    setAudioTracks([]);
    setSubtitleTracks([]);
    setAudioChoice("default");
    setSubtitleChoice("off");

    function syncTracks() {
      if (cancelled) return;

      const hls = hlsRef.current;
      const hlsAudio = hls?.audioTracks || [];
      const hlsSubtitles = hls?.subtitleTracks || [];

      if (hlsAudio.length) {
        setAudioTracks(
          hlsAudio.map((track, index) => ({
            key: `hls:${index}`,
            label: audioTrackLabel(track, index),
          }))
        );

        setAudioChoice(
          hls.audioTrack >= 0 ? `hls:${hls.audioTrack}` : "hls:0"
        );
      } else {
        const tracks = video.audioTracks;

        const list = Array.from(
          { length: tracks?.length || 0 },
          (_, index) => ({
            key: `native:${index}`,
            label: audioTrackLabel(tracks[index], index),
          })
        );

        setAudioTracks(list);

        setAudioChoice(
          list.length
            ? `native:${
                Array.from(
                  { length: tracks.length },
                  (_, i) => i
                ).find((i) => tracks[i].enabled) ?? 0
              }`
            : "default"
        );
      }

      if (hlsSubtitles.length) {
        setSubtitleTracks(
          hlsSubtitles.map((track, index) => ({
            key: `hls:${index}`,
            label: trackName(track, index, "Subtitle"),
          }))
        );

        setSubtitleChoice((previous) =>
          previous.startsWith("external:")
            ? previous
            : hls.subtitleTrack >= 0 && hls.subtitleDisplay
              ? `hls:${hls.subtitleTrack}`
              : "off"
        );
      } else {
        const tracks = video.textTracks;
        const list = [];

        for (let index = 0; index < (tracks?.length || 0); index++) {
          const track = tracks[index];

          if (
            (track.kind === "subtitles" || track.kind === "captions") &&
            track !== externalTrackRef.current?.track
          ) {
            list.push({
              key: `native:${index}`,
              label: trackName(track, list.length, "Subtitle"),
            });
          }
        }

        setSubtitleTracks(list);

        const active = list.find(
          (item) =>
            tracks[Number(item.key.split(":")[1])].mode === "showing"
        );

        setSubtitleChoice((previous) =>
          previous.startsWith("external:")
            ? previous
            : active?.key || "off"
        );
      }
    }

    function onMetadataReady() {
      if (!hdhubTrial) {
        window.clearTimeout(startupTimer);
        startupTimer = null;
        if (applePlayback) setMessage("");
      }
    }

    function onTrialCanPlay() {
      if (hdhubTrial && autoplayBlocked) {
        window.clearTimeout(startupTimer);
        setSmartStatus("");
      }
    }
    function onTrialPlaying() {
      if (!hdhubTrial) return;
      window.clearTimeout(startupTimer);
      const run = smartRunRef.current;
      if (run?.index === selected) run.started = true;
      setSmartStatus("");
      setMessage("");
    }
    if (hdhubTrial) {
      trialFailureRef.current = failSource;
      video.addEventListener("canplay", onTrialCanPlay);
      video.addEventListener("playing", onTrialPlaying);
      const run = smartRunRef.current;
      const remaining = run ? Math.max(1, run.deadline - Date.now()) : SMART_STARTUP_MS;
      startupTimer = window.setTimeout(() => failSource(useMkvTrial ? "MKV trial: no playable video within 35 seconds." : `${trialProviderLabel} could not start in time.`),
        useMkvTrial ? 35000 : Math.min(SMART_STARTUP_MS, remaining));
    }
    video.addEventListener("loadedmetadata", onMetadataReady);

    const trackEvents = ["loadedmetadata", "loadeddata"];

    trackEvents.forEach((event) =>
      video.addEventListener(event, syncTracks)
    );

    const autoplayEvents = ["loadedmetadata", "canplay"];

    autoplayEvents.forEach((event) =>
      video.addEventListener(event, startSelectedStream)
    );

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
        if (useMkvTrial) {
          setMessage("MKV trial: loading experimental browser remuxer…");
          const { startMkvRemux } = await import("../lib/safari-mkv-remux.mjs");
          if (cancelled || failed) return;
          mkvSession = startMkvRemux(video, item.url, {
            onStatus: value => { if (!cancelled && !failed) setMessage(value); },
            onDiagnostic: value => { if (!cancelled && !failed) lastMkvDiagnostic = value; },
            onError: failSource,
          });
          return;
        }
        const isHls =
          item.format === "HLS" ||
          /\.m3u8(?:[?#]|$)/i.test(item.url);

        // Use the same proven desktop HLS preference as Live TV, but only
        // on the dedicated Apple movie page. Do not change source selection
        // or the native playback path on iPhone, iPad, and Safari.
        const appleMoviePage = sourceEndpoint === "/api/apple-streams" && type === "movie";
        const nativeSupported = isHls && Boolean(video.canPlayType("application/vnd.apple.mpegurl"));
        const preferNative = hdhubTrial ? prefersNativeHls(navigator) : !appleMoviePage || prefersNativeHls(navigator);
        function loadNative() {
          video.src = item.url;
          video.load();
          startSelectedStream();
        }

        if (isHls && nativeSupported && preferNative) {
          loadNative();
        } else if (isHls) {
          let Hls;
          try {
            ({ default: Hls } = await import("hls.js"));
          } catch (error) {
            if (cancelled) return;
            if ((appleMoviePage || hdhubTrial) && nativeSupported) return loadNative();
            throw error;
          }

          if (cancelled) return;

          if (!Hls.isSupported()) {
            if ((appleMoviePage || hdhubTrial) && nativeSupported) return loadNative();
            failSource("This browser cannot play this HLS stream.");
            return;
          }

          const hls = new Hls({ enableWorker: true });

          hlsRef.current = hls;

          [
            Hls.Events.MANIFEST_PARSED,
            Hls.Events.AUDIO_TRACKS_UPDATED,
            Hls.Events.AUDIO_TRACK_SWITCHED,
            Hls.Events.SUBTITLE_TRACKS_UPDATED,
            Hls.Events.SUBTITLE_TRACK_SWITCH,
          ]
            .filter(Boolean)
            .forEach((event) => hls.on(event, syncTracks));

          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !cancelled) {
              const detail = appleMoviePage
                ? " (" + playbackDiagnostic("hls.js", data.type, data.details, data.response?.code ?? data.networkDetails?.status) + ")"
                : "";
              failSource(
                "This HLS stream could not load" + detail + ". The source may block browser access or use unsupported codecs."
              );
            }
          });

          hls.on(Hls.Events.MANIFEST_PARSED, startSelectedStream);

          hls.loadSource(item.url);
          hls.attachMedia(video);
        } else {
          video.src = item.url;
          video.load();
          startSelectedStream();
        }

        if (applePlayback && !hdhubTrial && !failed && !cancelled) {
          startupTimer = window.setTimeout(() => {
            if (!cancelled && !failed && video.readyState < 1) {
              failSource(
                "This Watch option didn't provide playable video to Safari. Try an HLS/MP4 option. If none works, the source needs an Apple-compatible version."
              );
            }
          }, 20000);
        }
      } catch {
        if (!cancelled) {
          failSource("Couldn't initialize this browser player.");
        }
      }
    }

    load();

    return () => {
      cancelled = true;
      mkvSession?.stop();

      window.clearTimeout(startupTimer);

      if (hdhubTrial) {
        if (trialFailureRef.current === failSource) trialFailureRef.current = null;
        video.removeEventListener("canplay", onTrialCanPlay);
        video.removeEventListener("playing", onTrialPlaying);
      }
      video.removeEventListener("loadedmetadata", onMetadataReady);

      trackEvents.forEach((event) =>
        video.removeEventListener(event, syncTracks)
      );

      autoplayEvents.forEach((event) =>
        video.removeEventListener(event, startSelectedStream)
      );

      nativeAudio?.removeEventListener?.("addtrack", syncTracks);
      nativeAudio?.removeEventListener?.("removetrack", syncTracks);
      nativeAudio?.removeEventListener?.("change", syncTracks);

      nativeText?.removeEventListener?.("addtrack", syncTracks);
      nativeText?.removeEventListener?.("removetrack", syncTracks);
      nativeText?.removeEventListener?.("change", syncTracks);

      if (externalTrackRef.current) {
        externalTrackRef.current.track.mode = "disabled";
        externalTrackRef.current.remove();
        externalTrackRef.current = null;
      }

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [selected, options, applePlayback, sourceEndpoint, type, hdhubTrial, trialProviderLabel, safariMkvTrial]);

  async function chooseWatch(index) {
    if (hdhubTrial && checkingSmart) return;
    if (hdhubTrial) {
      // Explicit source choice cancels startup-only automatic switching.
      smartRunRef.current = null;
      setSmartStatus("");
      autoAttemptRef.current = true;
    }
    const generation = requestGeneration.current;
    setError("");

    const requested = options[index];

    if (applePlayback && requested?.format === "MKV" && !(hdhubTrial && safariMkvTrial)) {
      setError(
        "This MKV Watch option isn't supported by Safari/iPhone. Try an HLS or compatible MP4 source; the provider must convert MKV to an Apple-supported format."
      );
      return;
    }

    const permission = await playbackGate.begin();

    if (hdhubTrial && generation !== requestGeneration.current) return;
    if (!permission.ok) {
      setError(
        permission.error +
          " Go to My Account if you need to register your device."
      );
      return;
    }

    if (selected === index) {
      videoRef.current?.play().catch(() =>
        setMessage("Press Play to start this stream.")
      );
    } else {
      setSelected(index);
    }
  }

  function chooseAudio(value) {
    if (value === "default") {
      setAudioChoice("default");
      setMenu(null);
      return;
    }

    const video = videoRef.current;
    const [kind, indexText] = value.split(":");
    const index = Number(indexText);

    try {
      if (
        kind === "hls" &&
        hlsRef.current &&
        index >= 0 &&
        index < hlsRef.current.audioTracks.length
      ) {
        hlsRef.current.audioTrack = index;
      } else if (
        kind === "native" &&
        video?.audioTracks &&
        index >= 0 &&
        index < video.audioTracks.length
      ) {
        for (let i = 0; i < video.audioTracks.length; i++) {
          video.audioTracks[i].enabled = i === index;
        }
      } else {
        return;
      }

      setAudioChoice(value);
      setMenu(null);
    } catch {
      // Keep existing playable track.
    }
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

      if (kind !== "hls" && video.textTracks) {
        for (let i = 0; i < video.textTracks.length; i++) {
          const track = video.textTracks[i];

          if (
            track.kind === "subtitles" ||
            track.kind === "captions"
          ) {
            track.mode =
              kind === "native" && i === index
                ? "showing"
                : "disabled";
          }
        }
      }

      if (kind === "external") {
        const item = externalSubtitles.find(
          (subtitle) => subtitle.index === index
        );

        if (!item) return;

        const el = document.createElement("track");

        el.kind = "subtitles";
        el.label = item.label;

        el.srclang =
          {
            eng: "en",
            hin: "hi",
            spa: "es",
            por: "pt",
            fre: "fr",
            fra: "fr",
            ger: "de",
            deu: "de",
            jpn: "ja",
            kor: "ko",
          }[item.lang] ||
          item.lang ||
          "und";

        el.src = `/api/test-subtitles?${subtitleQuery}&track=${index}`;
        el.default = true;

        el.addEventListener("load", () => {
          if (externalTrackRef.current === el) {
            el.track.mode = "showing";
          }
        });

        el.addEventListener("error", () => {
          if (externalTrackRef.current === el) {
            setSubtitleError(
              "This subtitle file could not load. Try another English track."
            );
          }
        });

        externalTrackRef.current = el;

        video.appendChild(el);
        el.track.mode = "showing";
      }

      setSubtitleChoice(value);
      setMenu(null);
    } catch {
      setSubtitleError(
        "This browser could not switch that subtitle track."
      );
    }
  }

  function togglePlayback() {
    const video = videoRef.current;

    if (!video) return;

    if (video.paused) {
      video.play().catch((err) => {
        if (err?.name === "NotAllowedError") {
          setMessage(
            "Tap Play to start video. Your browser blocked automatic playback with sound."
          );
        } else if (hdhubTrial) {
          trialFailureRef.current?.(`This ${trialProviderLabel} stream could not play on your browser.`);
        } else {
          setError(
            "This Watch option couldn't play on your browser. Try a compatible HLS/MP4 source."
          );
          playbackGate.end();
        }
      });
    } else {
      video.pause();
    }
  }

  function seek(value) {
    const video = videoRef.current;

    if (
      !video ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0
    ) {
      return;
    }

    const target = Math.max(
      0,
      Math.min(video.duration, Number(value))
    );

    if (!Number.isFinite(target)) return;

    try {
      video.currentTime = target;
      setCurrentTime(target);
    } catch {
      // Some providers cannot seek until enough data is loaded.
    }
  }

  function progressTimeAt(event) {
    const bounds = event.currentTarget.getBoundingClientRect();

    if (!duration || !bounds.width) return null;

    return Math.max(
      0,
      Math.min(
        duration,
        ((event.clientX - bounds.left) / bounds.width) * duration
      )
    );
  }

  function progressPointerDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const target = progressTimeAt(event);

    if (target === null) return;

    seekGestureRef.current = true;
    setSeekPreview(target);
    seek(target);
    revealControls();
  }

  function progressPointerUp(event) {
    if (!seekGestureRef.current) return;

    const target = progressTimeAt(event);

    seekGestureRef.current = false;

    if (target !== null) seek(target);

    setSeekPreview(null);
    revealControls();
  }

  function progressChange(event) {
    const target = Number(event.target.value);

    if (seekGestureRef.current) {
      setSeekPreview(target);
    } else {
      seek(target);
    }

    revealControls();
  }

  function syncBuffered() {
    const video = videoRef.current;

    if (!video || !video.buffered?.length) return;

    try {
      setBufferedEnd(
        video.buffered.end(video.buffered.length - 1)
      );
    } catch {
      // Buffered ranges can change during source transitions.
    }
  }

  function changeVolume(value) {
    const video = videoRef.current;

    if (!video) return;

    const next = Number(value);

    video.volume = next;
    video.muted = next === 0;

    setVolume(next);
    setMuted(next === 0);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (playerRef.current?.requestFullscreen) {
        await playerRef.current.requestFullscreen();
      } else if (videoRef.current?.webkitEnterFullscreen) {
        videoRef.current.webkitEnterFullscreen();
      }
    } catch {
      // Fullscreen is restricted on some mobile browsers.
    }
  }

  function onVideoError() {
    if (selected < 0) return;
    if (hdhubTrial) {
      trialFailureRef.current?.(`This ${trialProviderLabel} stream could not play on your browser.`);
      return;
    }

    const code = videoRef.current?.error?.code;

    const detail =
      code === 4
        ? "The media format or codec is not supported in this browser."
        : code === 3
          ? "This browser couldn't decode the video/audio."
          : code === 2
            ? "The video request failed. The media host may block Safari or the connection."
            : "This stream isn't playable or reachable in this browser.";

    setError(
      `${detail} Try a different Watch option, preferably HLS or MP4 on Apple devices.`
    );

    playbackGate.end();
  }

  function handlePointerMove(event) {
    if (event.pointerType === "touch") return;

    const next = { x: event.clientX, y: event.clientY };
    const last = lastPointerRef.current;

    if (
      !last ||
      Math.hypot(next.x - last.x, next.y - last.y) >= 3
    ) {
      lastPointerRef.current = next;
      revealControls();
    }
  }

  function revealControls() {
    setControlsVisible(true);

    window.clearTimeout(hideControlsTimer.current);

    if (
      videoRef.current &&
      !videoRef.current.paused &&
      !menu
    ) {
      hideControlsTimer.current = window.setTimeout(
        () => setControlsVisible(false),
        3200
      );
    }
  }

  useEffect(() => {
    window.clearTimeout(hideControlsTimer.current);

    if (playing && !menu && selected >= 0) {
      hideControlsTimer.current = window.setTimeout(
        () => setControlsVisible(false),
        3200
      );
    } else {
      setControlsVisible(true);
    }

    return () =>
      window.clearTimeout(hideControlsTimer.current);
  }, [playing, menu, selected]);

  useEffect(
    () => () => {
      window.clearTimeout(hideControlsTimer.current);
      window.clearTimeout(skipToastTimer.current);
    },
    []
  );

  function skipBy(seconds) {
    const video = videoRef.current;

    if (!video || selected < 0) return;

    const availableEnd =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : video.seekable.length
          ? video.seekable.end(video.seekable.length - 1)
          : null;

    if (availableEnd == null) return;

    const start = video.seekable.length
      ? video.seekable.start(0)
      : 0;

    const target = Math.max(
      start,
      Math.min(
        availableEnd,
        (Number.isFinite(video.currentTime)
          ? video.currentTime
          : start) + seconds
      )
    );

    video.currentTime = target;
    setCurrentTime(target);

    setSkipToast(seconds > 0 ? "+10s" : "−10s");

    window.clearTimeout(skipToastTimer.current);

    skipToastTimer.current = window.setTimeout(
      () => setSkipToast(""),
      850
    );

    revealControls();
  }

  function toggleMute() {
    const video = videoRef.current;

    if (video) {
      video.muted = !video.muted;
      setMuted(video.muted);
    }

    revealControls();
  }

  useEffect(() => {
    if (selected < 0) return;

    const onKeyDown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const element = event.target;

      if (
        element?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(element?.tagName)
      ) {
        return;
      }

      const wrap = playerRef.current;
      const root = wrap?.closest(".test-stream-layout");

      if (!wrap || !root) return;

      const active = document.activeElement;

      const elsewhere =
        active &&
        active !== document.body &&
        active !== document.documentElement &&
        !root.contains(active);

      if (elsewhere && document.fullscreenElement !== wrap) return;

      const box = wrap.getBoundingClientRect();

      if (
        document.fullscreenElement !== wrap &&
        (box.bottom <= 0 || box.top >= window.innerHeight)
      ) {
        return;
      }

      const onButton =
        element?.tagName === "BUTTON" ||
        element?.tagName === "A";

      switch (event.code) {
        case "Space":
        case "KeyK":
          if (onButton || event.repeat) return;

          event.preventDefault();
          togglePlayback();
          revealControls();
          break;

        case "ArrowLeft":
          event.preventDefault();
          skipBy(-10);
          break;

        case "ArrowRight":
          event.preventDefault();
          skipBy(10);
          break;

        case "KeyF":
          if (onButton) return;

          event.preventDefault();
          toggleFullscreen();
          revealControls();
          break;

        case "KeyM":
          if (onButton) return;

          event.preventDefault();
          toggleMute();
          break;

        case "Escape":
          if (menu) {
            event.preventDefault();
            setMenu(null);
            revealControls();
          }
          break;

        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () =>
      window.removeEventListener("keydown", onKeyDown);
  }, [selected, menu, options, playing]);

  return (
    <section
      className="test-stream-layout"
      aria-label="More streaming options"
    >
      <div className="test-stream-main">
        {hdhubTrial && trialProviderChoices.length > 1 && (
          <nav aria-label="Test a streaming provider" style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:16}}>
            {trialProviderChoices.map(({id:providerId,label}) => {
              const params = new URLSearchParams();
              // Always make the chosen provider explicit; otherwise Safari's
              // default would route a deliberate HDHub test back to Apple.
              params.set("provider",providerId);
              if (type === "tv") {
                params.set("season",String(season));
                params.set("episode",String(episode));
              }
              const query = params.toString();
              const active = trialProvider === providerId;
              return active ? (
                <span key={providerId} className="btn primary" aria-current="page">▶ {label} Smart Play</span>
              ) : (
                <a key={providerId} className="btn glass" href={`/hdhub-play/${type}/${id}${query ? "?" + query : ""}`}>▶ {label} Smart Play</a>
              );
            })}
          </nav>
        )}
        <div
          className="test-stream-video-wrap ym-player"
          ref={playerRef}
          tabIndex={selected >= 0 ? 0 : -1}
          onPointerMove={
            selected >= 0 ? handlePointerMove : undefined
          }
          onPointerLeave={() => {
            lastPointerRef.current = null;
          }}
          onPointerDown={
            selected >= 0 ? revealControls : undefined
          }
          onFocusCapture={
            selected >= 0 ? revealControls : undefined
          }
          aria-label="YMCINEMA video player; Space play or pause, arrow keys skip ten seconds"
        >
          {selected < 0 && (
            <div className="test-stream-idle">
              <span className="test-stream-idle-icon">▶</span>
              <h2>{hdhubTrial ? loading || checkingSmart ? "Preparing your stream" : "Ready to watch" : "Choose a stream"}</h2>
              <p>{hdhubTrial ? smartStatus || (loading ? `Finding ${trialProviderLabel} sources…` : !options.length ? `No sources from ${trialProviderLabel} for this title.` : "Try automatic playback or a Watch option.") : "Select a Watch option to start watching."}</p>
              {hdhubTrial && !loading && !checkingSmart && options.length > 0 && (
                <button type="button" className="btn primary" onClick={beginSmartPlay}>▶ Smart Play</button>
              )}
            </div>
          )}

          <video
            ref={videoRef}
            className={
              selected < 0
                ? "test-stream-video-hidden"
                : "test-stream-video"
            }
            playsInline
            autoPlay={hdhubTrial || !applePlayback}
            controls={applePlayback && nativePlayer}
            preload="metadata"
            onError={onVideoError}
            aria-label="Movie playback"
            onClick={() => {
              if (selected >= 0 && !nativePlayer) {
                togglePlayback();
                revealControls();
              }
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => {
              if (!seekGestureRef.current) {
                setCurrentTime(event.currentTarget.currentTime);
              }
            }}
            onProgress={syncBuffered}
            onEnded={() => playbackGate.end()}
            onDurationChange={(event) =>
              setDuration(
                Number.isFinite(event.currentTarget.duration)
                  ? event.currentTarget.duration
                  : 0
              )
            }
            onVolumeChange={(event) => {
              setVolume(event.currentTarget.volume);
              setMuted(event.currentTarget.muted);
            }}
          />

          {selected >= 0 && !nativePlayer && (
            <>
              <div
                className={`ym-player-ui ${
                  controlsVisible || !playing || menu
                    ? "is-visible"
                    : ""
                }`}
              >
                <div
                  className="ym-player-gradient"
                  aria-hidden="true"
                />

                <div className="ym-player-top">
                  <div className="ym-player-brand">
                    YM<span>CINEMA</span>
                  </div>

                  <div className="ym-player-now">
                    <strong>
                      {options[selected]?.label?.replace(/ · HLS test$/, "") || "Your movie"}
                    </strong>
                  </div>
                </div>

                <div className="ym-player-center" aria-label="Playback">
                  <button
                    type="button"
                    className="ym-player-center-action"
                    onClick={() => skipBy(-10)}
                    aria-label="Rewind 10 seconds"
                    title="Rewind 10 seconds (←)"
                  >
                    <PlayerIcon name="back" size={43} />
                    <span>10</span>
                  </button>

                  <button
                    type="button"
                    className="ym-player-center-action ym-player-center-play"
                    onClick={() => {
                      togglePlayback();
                      revealControls();
                    }}
                    aria-label={playing ? "Pause" : "Play"}
                    title="Play / Pause (Space)"
                  >
                    <PlayerIcon
                      name={playing ? "pause" : "play"}
                      size={40}
                    />
                  </button>

                  <button
                    type="button"
                    className="ym-player-center-action"
                    onClick={() => skipBy(10)}
                    aria-label="Forward 10 seconds"
                    title="Forward 10 seconds (→)"
                  >
                    <PlayerIcon name="forward" size={43} />
                    <span>10</span>
                  </button>
                </div>

                <div className="ym-player-bottom">
                  <div className="ym-player-timeline">
                    <div
                      className="ym-player-progress-shell"
                      style={{
                        "--ym-played": `${
                          duration
                            ? Math.min(
                                100,
                                ((seekPreview ?? currentTime) /
                                  duration) *
                                  100
                              )
                            : 0
                        }%`,
                        "--ym-buffered": `${
                          duration
                            ? Math.min(
                                100,
                                (bufferedEnd / duration) * 100
                              )
                            : 0
                        }%`,
                      }}
                    >
                      <span
                        className="ym-player-progress-rail"
                        aria-hidden="true"
                      />

                      <input
                        className="ym-player-progress"
                        type="range"
                        aria-label="Seek video"
                        aria-valuetext={`${clock(
                          seekPreview ?? currentTime
                        )} of ${clock(duration)}`}
                        min="0"
                        max={duration || 1}
                        step="0.1"
                        value={Math.min(
                          Math.max(
                            seekPreview ?? currentTime,
                            0
                          ),
                          duration || 1
                        )}
                        onPointerDown={progressPointerDown}
                        onPointerUp={progressPointerUp}
                        onPointerCancel={() => {
                          seekGestureRef.current = false;
                          setSeekPreview(null);
                        }}
                        onChange={progressChange}
                        disabled={!duration}
                      />
                    </div>

                    <div className="ym-player-times">
                      <span>
                        {clock(seekPreview ?? currentTime)}
                      </span>
                      <span>{clock(duration)}</span>
                    </div>
                  </div>

                  <div
                    className="ym-player-toolbar"
                    aria-label="Video controls"
                  >
                    <div className="ym-player-toolbar-left">
                      <button
                        type="button"
                        className="ym-player-tool ym-player-main-tool"
                        onClick={() => {
                          togglePlayback();
                          revealControls();
                        }}
                        aria-label={playing ? "Pause" : "Play"}
                        title="Play / Pause (Space)"
                      >
                        <PlayerIcon
                          name={playing ? "pause" : "play"}
                          size={25}
                        />
                      </button>

                      <button
                        type="button"
                        className="ym-player-tool ym-player-skip-tool"
                        onClick={() => skipBy(-10)}
                        aria-label="Rewind 10 seconds"
                        title="Rewind 10 seconds (←)"
                      >
                        <PlayerIcon name="back" size={24} />
                        <small>10</small>
                      </button>

                      <button
                        type="button"
                        className="ym-player-tool ym-player-skip-tool"
                        onClick={() => skipBy(10)}
                        aria-label="Forward 10 seconds"
                        title="Forward 10 seconds (→)"
                      >
                        <PlayerIcon name="forward" size={24} />
                        <small>10</small>
                      </button>

                      <button
                        type="button"
                        className="ym-player-tool"
                        onClick={toggleMute}
                        aria-label={muted ? "Unmute" : "Mute"}
                        title="Mute / Unmute (M)"
                      >
                        <PlayerIcon
                          name={
                            muted || !volume ? "mute" : "volume"
                          }
                          size={22}
                        />
                      </button>

                      <input
                        className="ym-player-volume"
                        type="range"
                        aria-label="Volume"
                        min="0"
                        max="1"
                        step="0.05"
                        value={muted ? 0 : volume}
                        onChange={(event) => {
                          changeVolume(event.target.value);
                          revealControls();
                        }}
                      />

                      <span className="ym-player-toolbar-time">
                        {options[selected]?.label?.replace(/ · HLS test$/, "") || "Now playing"}
                      </span>
                    </div>

                    <div className="ym-player-toolbar-right">
                      <button
                        type="button"
                        className={`ym-player-tool ym-player-captions ${
                          menu ? "is-active" : ""
                        }`}
                        onClick={() => {
                          setMenu(menu ? null : "root");
                          setControlsVisible(true);
                        }}
                        aria-label="Audio and subtitles"
                        aria-expanded={Boolean(menu)}
                        title="Audio and subtitles"
                      >
                        <PlayerIcon name="captions" size={23} />
                        <span>Audio &amp; Subtitles</span>
                      </button>

                      <button
                        type="button"
                        className="ym-player-tool"
                        onClick={() => {
                          toggleFullscreen();
                          revealControls();
                        }}
                        aria-label={
                          fullscreen
                            ? "Exit fullscreen"
                            : "Fullscreen"
                        }
                        title="Fullscreen (F)"
                      >
                        <PlayerIcon
                          name={fullscreen ? "shrink" : "expand"}
                          size={21}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {menu && (
                  <div
                    className="ym-player-settings"
                    role="group"
                    aria-label="Player settings"
                  >
                    <div className="ym-player-menu-title">
                      {menu !== "root" && (
                        <button
                          type="button"
                          onClick={() => setMenu("root")}
                          aria-label="Back to player settings"
                        >
                          <PlayerIcon
                            name="chevronLeft"
                            size={19}
                          />
                        </button>
                      )}

                      <strong>
                        {menu === "root"
                          ? "Audio & Subtitles"
                          : menu === "audio"
                            ? "Audio"
                            : "Subtitles"}
                      </strong>

                      <button
                        type="button"
                        onClick={() => setMenu(null)}
                        aria-label="Close settings"
                      >
                        <PlayerIcon name="close" size={19} />
                      </button>
                    </div>

                    {menu === "root" && (
                      <>
                        <button
                          className="ym-player-menu-item"
                          type="button"
                          onClick={() => setMenu("audio")}
                        >
                          <span>
                            Audio
                            <small>
                              {audioTracks.find(
                                (track) => track.key === audioChoice
                              )?.label || "Default"}
                            </small>
                          </span>

                          <PlayerIcon name="arrow" size={18} />
                        </button>

                        <button
                          className="ym-player-menu-item"
                          type="button"
                          onClick={() => setMenu("subtitles")}
                        >
                          <span>
                            Subtitles
                            <small>
                              {subtitleChoice === "off"
                                ? "Off"
                                : subtitleTracks.find(
                                    (track) =>
                                      track.key === subtitleChoice
                                  )?.label ||
                                  externalSubtitles.find(
                                    (track) =>
                                      `external:${track.index}` ===
                                      subtitleChoice
                                  )?.label ||
                                  "On"}
                            </small>
                          </span>

                          <PlayerIcon name="arrow" size={18} />
                        </button>
                      </>
                    )}

                    {menu === "audio" && (
                      <>
                        {!audioTracks.length && (
                          <button
                            className="ym-player-menu-item is-active"
                            type="button"
                            onClick={() => chooseAudio("default")}
                          >
                            <span>Track 1 (Default)</span>
                            <PlayerIcon name="check" size={18} />
                          </button>
                        )}

                        {audioTracks.map((track) => (
                          <button
                            className={`ym-player-menu-item ${
                              audioChoice === track.key
                                ? "is-active"
                                : ""
                            }`}
                            type="button"
                            key={track.key}
                            onClick={() => chooseAudio(track.key)}
                          >
                            <span>{track.label}</span>

                            {audioChoice === track.key && (
                              <PlayerIcon name="check" size={18} />
                            )}
                          </button>
                        ))}
                      </>
                    )}

                    {menu === "subtitles" && (
                      <>
                        <button
                          className={`ym-player-menu-item ${
                            subtitleChoice === "off"
                              ? "is-active"
                              : ""
                          }`}
                          type="button"
                          onClick={() => chooseSubtitle("off")}
                        >
                          <span>Off</span>

                          {subtitleChoice === "off" && (
                            <PlayerIcon name="check" size={18} />
                          )}
                        </button>

                        {subtitleTracks.map((track) => (
                          <button
                            className={`ym-player-menu-item ${
                              subtitleChoice === track.key
                                ? "is-active"
                                : ""
                            }`}
                            type="button"
                            key={track.key}
                            onClick={() => chooseSubtitle(track.key)}
                          >
                            <span>{track.label}</span>

                            {subtitleChoice === track.key && (
                              <PlayerIcon name="check" size={18} />
                            )}
                          </button>
                        ))}

                        {externalSubtitles.length > 0 && (
                          <div className="ym-player-menu-heading">
                            Additional subtitles
                          </div>
                        )}

                        {externalSubtitles.map((track) => (
                          <button
                            className={`ym-player-menu-item ${
                              subtitleChoice ===
                              `external:${track.index}`
                                ? "is-active"
                                : ""
                            }`}
                            type="button"
                            key={track.index}
                            onClick={() =>
                              chooseSubtitle(
                                `external:${track.index}`
                              )
                            }
                          >
                            <span>{track.label}</span>

                            {subtitleChoice ===
                              `external:${track.index}` && (
                              <PlayerIcon name="check" size={18} />
                            )}
                          </button>
                        ))}

                        {!subtitleTracks.length &&
                          !externalSubtitles.length && (
                            <p className="ym-player-menu-note">
                              {loadingSubtitles
                                ? "Looking for subtitles…"
                                : "No selectable subtitles found for this title."}
                            </p>
                          )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {skipToast && (
                <div
                  className="ym-player-skip-toast"
                  aria-live="polite"
                >
                  {skipToast}
                </div>
              )}
            </>
          )}
        </div>

        {applePlayback && selected >= 0 && (
          <div
            className="test-stream-help"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <span>
              {safariMkvTrial && hdhubTrial && options[selected]?.format === "MKV"
                ? "MKV experiment · original media copied into MP4 fragments. Seeking is limited to buffered video; embedded subtitles and casting are not supported by this trial."
                : "Apple playback · HLS/MP4 sources recommended."}
            </span>

            <button
              type="button"
              onClick={() =>
                setNativePlayer((value) => !value)
              }
              style={{
                color: "#fff",
                border: "1px solid #ffffff55",
                borderRadius: 9,
                background: "#28212b",
                padding: "9px 12px",
                cursor: "pointer",
                fontWeight: 700,
              }}
            >
              {nativePlayer
                ? "YMCINEMA controls"
                : "Try Apple video controls"}
            </button>
          </div>
        )}

        {castingPreview && selected >= 0 && options[selected] && !error && !(applePlayback && hdhubTrial && safariMkvTrial && options[selected].format === "MKV") && (
          <YmCastPreview key={`${type}:${id}:${season}:${episode}:${selected}`}
            videoRef={videoRef} source={options[selected]} apple={applePlayback}
            authorize={playbackGate.begin} />
        )}

        {subtitleError && (
          <p className="test-stream-alert" role="alert">
            {subtitleError}
          </p>
        )}

        {error && (
          <p className="test-stream-alert" role="alert">
            {error}
          </p>
        )}

        {message && !error && (
          <p className="test-stream-help">{message}</p>
        )}
        {hdhubTrial && smartStatus && selected >= 0 && !error && (
          <p className="test-stream-help" role="status">{smartStatus}</p>
        )}
        {hdhubTrial && (
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:14}}>
            {fallbackEnabled && <a className="btn glass" href={`/apple-streams/${type}/${id}${type === "tv" ? `?season=${season}&episode=${episode}` : ""}`}>Apple Streams</a>}
            {fallbackEnabled && <a className="btn glass" href={`/more-streams/${type}/${id}${type === "tv" ? `?season=${season}&episode=${episode}` : ""}`}>More Streams</a>}
            <a className="btn glass" href={`/watch/${type}/${id}${type === "tv" ? `?season=${season}&episode=${episode}` : ""}`}>Original Play</a>
          </div>
        )}
      </div>

      <aside className="test-stream-aside">
        <div className="test-stream-sources-heading">
          <small>YMCINEMA</small>
          <h2>{preferHdHub ? "Available streams" : hdhubTrial ? `${trialProviderLabel} streams` : "Available streams"}</h2>
          <p>{hdhubTrial ? "Automatic startup, or choose a Watch option manually." : "Select a Watch option."}</p>
          {hdhubTrial && selected >= 0 && (
            <button type="button" className="btn primary" onClick={restartSmartPlay}
              disabled={checkingSmart || loading} style={{marginTop:12}}>▶ Smart Play</button>
          )}
        </div>

        {type === "tv" && seasons.length > 0 && (
          <div
            className="more-streams-episode-picker"
            aria-label="Select season and episode"
          >
            <label>
              Season
              <select
                value={season}
                onChange={(event) => {
                  setSeason(Number(event.target.value));
                  setEpisode(1);
                }}
              >
                {seasons.map((item) => (
                  <option
                    key={item.number}
                    value={item.number}
                  >
                    {item.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Episode
              <select
                value={episode}
                onChange={(event) =>
                  setEpisode(Number(event.target.value))
                }
              >
                {Array.from(
                  { length: episodeCount },
                  (_, index) => (
                    <option
                      key={index + 1}
                      value={index + 1}
                    >
                      Episode {index + 1}
                    </option>
                  )
                )}
              </select>
            </label>
          </div>
        )}

        {type === "tv" && seasons.length === 0 && (
          <p className="test-stream-help">
            Episodes are not available for this series.
          </p>
        )}

        {loading && (
          <p className="test-stream-help">Loading streams…</p>
        )}

        {!loading && !options.length && !error && (
          <p className="test-stream-help">
            No streams available for this selection.
          </p>
        )}

        {!loading && hlsTest && hlsTest.state !== "not-configured" && (
          <p className="test-stream-help" role="status">
            {hlsTest.state === "candidates" ? `${hlsTest.count} stream${hlsTest.count === 1 ? "" : "s"} available. Select a Watch option to start watching.` :
              hlsTest.state === "none" ? "No compatible HLS streams are currently available." :
              hlsTest.state === "duplicate" ? "All available HLS streams are already listed." :
              hlsTest.state === "partial" ? "No compatible HLS streams found. Some sources may be temporarily unavailable." :
              "Sources are temporarily unavailable. Existing Watch options are unaffected."}
          </p>
        )}

        {applePlayback && (
          <p className="test-stream-help">
            {hdhubTrial && safariMkvTrial ? "MKV experiment: select an MKV Watch option to test browser playback." : "On iPhone, iPad, or Safari, try HLS or MP4 first. MKV may require a compatible version from the source provider."}
          </p>
        )}

        <div className="test-stream-source-list">
          {options.map((item, i) => (
            <button
              type="button"
              key={`${i}-${item.url}`}
              onClick={() => chooseWatch(i)}
              disabled={hdhubTrial && checkingSmart}
              className={`test-stream-source ${
                selected === i ? "is-selected" : ""
              }`}
              aria-pressed={selected === i}
            >
              <span className="test-stream-source-play">▶</span>

              <span>
                <strong>{item.label?.replace(/ · HLS test$/, "") || item.provider || `Stream ${i + 1}`}</strong>

                <small>
                  {preferHdHub && item.preferred ? "HDHub · " : ""}{item.quality || "Unknown quality"} ·{" "}
                  {item.format || "Unknown format"}
                  {applePlayback &&
                  (item.format === "HLS" ||
                    item.format === "MP4")
                    ? " · Apple-friendly format"
                    : ""}
                  {applePlayback && item.format === "MKV"
                    ? (hdhubTrial && safariMkvTrial ? " · MKV experiment" : " · Unsupported on iPhone")
                    : ""}
                </small>
              </span>

              <span className="test-stream-source-arrow">›</span>
            </button>
          ))}
        </div>
      </aside>
    </section>
  );
}
