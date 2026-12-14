"use client";
import { useEffect, useRef, useState } from "react";

export default function MkvDiagnostic() {
  const video = useRef(null);
  const current = useRef(null);
  const run = useRef(0);
  const timer = useRef(null);
  const [log, setLog] = useState([]);
  const [mode, setMode] = useState("");
  const add = text => setLog(old => [...old.slice(-24),text]);
  function stop() {
    run.current++;
    clearTimeout(timer.current);
    current.current?.stop();
    current.current = null;
    if (video.current) {
      video.current.pause();
      video.current.removeAttribute("src");
      video.current.load();
    }
  }
  useEffect(() => () => stop(), []);
  async function test(kind) {
    stop();
    const attempt = run.current;
    setMode(kind);
    setLog([]);
    const v = video.current;
    const active = () => run.current===attempt;
    const note = s => { if(active()) add(s); };
    timer.current=setTimeout(()=>{
      if(!active())return;
      note("TIMEOUT: sample did not begin playing within 35 seconds.");
      stop();
    },35000);
    if(kind==="mp4"){
      note("Native MP4 comparison");
      v.src="/mkv-diagnostic-sample.mp4";
      v.play().catch(()=>note("Tap Play if Safari requires a gesture."));
      return;
    }
    try {
      note("Loading generated MKV sample…");
      const {startMkvRemux}=await import("../lib/safari-mkv-remux.mjs");
      const response=await fetch("/mkv-diagnostic-sample.mkv",{cache:"no-store"});
      if(!response.ok)throw new Error("Sample download failed");
      const blob=await response.blob();
      if(!active())return;
      note("Sample downloaded: "+blob.size+" bytes");
      current.current=startMkvRemux(v,blob,{
        onStatus:note, onDiagnostic:note,
        onTrack:t=>note("Video: "+t.videoCodec+" / Audio: "+(t.audioCodec||"none")),
        onError: message=>{clearTimeout(timer.current);note(message);}
      });
    }catch{clearTimeout(timer.current);note("Sample or player could not be loaded.");}
  }
  return <main className="test-stream-page"><div className="test-stream-inner" style={{maxWidth:760,margin:"auto",paddingTop:100}}>
    <header className="test-stream-header"><h1>Safari playback diagnostic</h1><p>Test a generated four-second video with a tone. Compare normal MP4 against browser-remuxed MKV. No provider requests are made on this page.</p></header>
    <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:16}}>
      <button className="btn glass" onClick={()=>test("mp4")}>1. Test native MP4</button>
      <button className="btn glass" onClick={()=>test("mkv")}>2. Test MKV</button>
    </div>
    <video ref={video} controls playsInline preload="metadata" style={{width:"100%",aspectRatio:"16/9",background:"#050505",borderRadius:12}}
      onCanPlay={()=>{if(mode==="mkv"){add("Ready. Tap ▶ if not playing.");video.current?.play().catch(()=>add("Tap ▶ to start."));}}}
      onPlaying={()=>{clearTimeout(timer.current);add("PLAYING: "+mode.toUpperCase());}}
      onError={()=>{if(video.current?.error && mode){clearTimeout(timer.current);add("Video error code: "+video.current.error.code);}}}
      onEnded={()=>add("Sample finished.")}/>
    <div aria-live="polite" style={{padding:16,marginTop:16,background:"#181b22",borderRadius:12,whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:14,lineHeight:1.6}}>
      {log.length?log.join("\n"):"Choose a test above."}
    </div>
  </div></main>;
}
