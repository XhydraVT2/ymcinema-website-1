"use client";

import { useEffect, useRef, useState } from "react";
import { castMediaType } from "../lib/casting-preview.mjs";

let sdkPromise;
function getCastContext() {
  if (window.cast?.framework && window.chrome?.cast?.isAvailable) {
    return Promise.resolve(window.cast.framework.CastContext.getInstance());
  }
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      let timer;
      const previous = window.__onGCastApiAvailable;
      const finish = (ok) => {
        clearTimeout(timer);
        if (window.__onGCastApiAvailable === callback) window.__onGCastApiAvailable = previous;
        if (ok && window.cast?.framework) resolve(window.cast.framework.CastContext.getInstance());
        else { script.remove(); reject(new Error("Cast unavailable")); }
      };
      const callback = (available) => {
        try { previous?.(available); } finally { finish(available); }
      };
      window.__onGCastApiAvailable = callback;
      script.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
      script.async = true;
      script.onerror = () => finish(false);
      timer = setTimeout(() => finish(false), 15000);
      document.head.appendChild(script);
    }).catch(error => { sdkPromise = undefined; throw error; });
  }
  return sdkPromise;
}

export default function YmCastPreview({ videoRef, source, apple, authorize }) {
  const [status, setStatus] = useState("");
  const [phase, setPhase] = useState("idle");
  const contextRef = useRef(null);
  const sessionRef = useRef(null);
  const alive = useRef(false);
  const busy = useRef(false);
  const remoteLoaded = useRef(false);
  const type = castMediaType(source);

  function stop() {
    const session = sessionRef.current;
    sessionRef.current = null;
    remoteLoaded.current = false;
    if (session) {
      try { session.endSession(true); } catch {}
    }
  }

  useEffect(() => {
    alive.current = true;
    const close = () => { alive.current = false; stop(); };
    const video = videoRef.current;
    const localPlayback = () => {
      if (!remoteLoaded.current) return;
      stop();
      setPhase("ready");
      setStatus("Casting stopped. Playing on this device.");
    };
    video?.addEventListener("play", localPlayback);
    window.addEventListener("pagehide", close);
    return () => {
      video?.removeEventListener("play", localPlayback);
      window.removeEventListener("pagehide", close);
      close();
    };
  }, []);

  function airplay() {
    const video = videoRef.current;
    if (typeof video?.webkitShowPlaybackTargetPicker !== "function") {
      setStatus("Use Screen Mirroring in Control Center if the AirPlay video picker is unavailable.");
      return;
    }
    try {
      video.webkitShowPlaybackTargetPicker();
      setStatus("If only audio plays, disconnect AirPlay and try Screen Mirroring in Control Center or another Watch option.");
    } catch {
      setStatus("AirPlay picker unavailable. Try the Apple video controls or Screen Mirroring.");
    }
  }

  async function castToTv() {
    if (busy.current) return;
    if (sessionRef.current) {
      stop();
      setPhase("ready");
      setStatus("Casting stopped. Press Play to continue on this device.");
      return;
    }
    if (!type || !videoRef.current) return;
    busy.current = true;
    try {
      if (!contextRef.current) {
        setPhase("loading");
        const context = await getCastContext();
        if (!alive.current) return;
        context.setOptions({
          receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
          autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.TAB_AND_ORIGIN_SCOPED,
          resumeSavedSession: false,
        });
        contextRef.current = context;
        setPhase("ready");
        setStatus("Cast is ready. Tap again to select your TV.");
        return;
      }
      // Start picker synchronously from the second user gesture.
      const context = contextRef.current;
      setPhase("connecting");
      await context.requestSession();
      const session = context.getCurrentSession();
      if (!session) throw new Error("No receiver");
      if (!alive.current) { session.endSession(true); return; }
      sessionRef.current = session;
      // Recheck the same viewing slot before sending anything to a receiver.
      const permission = await authorize();
      if (!alive.current || sessionRef.current !== session) { session.endSession(true); return; }
      if (!permission.ok) throw new Error("Access denied");
      const video = videoRef.current;
      if (!video) throw new Error("Player closed");
      const info = new window.chrome.cast.media.MediaInfo(source.url, type);
      info.streamType = window.chrome.cast.media.StreamType.BUFFERED;
      const request = new window.chrome.cast.media.LoadRequest(info);
      request.currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      request.autoplay = !video.paused;
      await session.loadMedia(request);
      if (!alive.current || sessionRef.current !== session) { session.endSession(true); return; }
      video.pause();
      remoteLoaded.current = true;
      setPhase("casting");
      setStatus("Sent to your TV. Keep this page open, and use Stop casting before leaving.");
    } catch {
      stop();
      if (alive.current) {
        setPhase(contextRef.current ? "ready" : "idle");
        setStatus("Cast could not start. Continue watching here, or mirror your screen using Google Home (Android) or Cast tab (desktop Chrome).");
      }
    } finally { busy.current = false; }
  }

  return (
    <div className="test-stream-help" style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <button type="button" onClick={apple ? airplay : castToTv}
        disabled={!apple && (!type || phase === "loading" || phase === "connecting")}
        style={{display:"inline-flex",alignItems:"center",gap:8,color:"#fff",background:"#28212b",border:"1px solid #ffffff55",borderRadius:9,padding:"9px 12px",fontWeight:700,cursor:"pointer"}}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {apple ? <><path d="M5 17H3V4h18v13h-2"/><path d="m12 15 6 6H6z"/></> : <><path d="M3 4h18v13h-8M3 11a6 6 0 0 1 6 6M3 15a2 2 0 0 1 2 2M3 19h.01"/></>}
        </svg>
        {apple ? "AirPlay" : phase === "casting" ? "Stop casting" : phase === "loading" ? "Preparing Cast…" : phase === "connecting" ? "Connecting…" : "Google Cast"}
      </button>
      <span role="status">{status || (apple ? "Send video to Apple TV. If necessary, use Screen Mirroring." : type ? "Cast to a compatible TV · preview only" : "This Watch option cannot be sent directly to a TV.")}</span>
    </div>
  );
}
