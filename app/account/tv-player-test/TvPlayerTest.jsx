'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {useYmPlaybackGate} from '../../../lib/ym-auth/useYmPlaybackGate';
import {durationCompatible} from '../../../lib/ym-auth/tv-position-test.mjs';
import styles from './player.module.css';

const endpoint='/api/ym-auth/tv-player-test';
const fmt=ms=>{
  if(!Number.isFinite(ms)||ms<0)return '—';
  const s=Math.floor(ms/1000);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(v=>String(v).padStart(2,'0')).join(':');
};
const formatName={hls:'HLS',mp4:'MP4',webm:'WebM',mkv:'MKV · experimental',unknown:'Direct · unverified'};
async function request(body) {
  const r=await fetch(endpoint,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await r.json().catch(()=>null);
  if(!r.ok||!result?.ok)throw new Error(result?.error||'Test request failed.');
  return result;
}

export default function TvPlayerTest({selection}) {
  const token=useRef(null),generation=useRef(0),mounted=useRef(true);
  const [result,setResult]=useState(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [selected,setSelected]=useState(0);
  const gate=useYmPlaybackGate(()=>{
    generation.current++;
    token.current=null;
    setResult(null);
    setLoading(false);
    setError('Viewing access expired. Start a new test session.');
  });
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;generation.current++;token.current=null;};
  },[]);
  async function start() {
    if(loading)return;
    const job=++generation.current;
    setLoading(true);setError('');setResult(null);setSelected(0);
    try {
      const access=await gate.begin();
      if(!mounted.current||job!==generation.current){await gate.end();return;}
      if(!access.ok||!access.sessionToken)throw new Error(access.error||'Active website viewing session required.');
      token.current=access.sessionToken;
      const response=await request({...selection,sessionToken:token.current,operation:'resolve'});
      if(!mounted.current||job!==generation.current)return;
      setResult(response);
      if(!response.streams.length){
        setError('No direct browser-testable stream returned for this title. Your TV can play formats the website may not support.');
        token.current=null;await gate.end();
      }
    }catch(e){
      if(mounted.current&&job===generation.current){setError(e.message||'Could not start test.');token.current=null;await gate.end();}
    }finally{
      if(mounted.current&&job===generation.current)setLoading(false);
    }
  }
  async function stop(){
    generation.current++;token.current=null;setResult(null);setLoading(false);setError('');
    await gate.end();
  }
  async function sendPosition(positionMs,durationMs){
    if(!token.current)throw new Error('Start a test session first.');
    return request({...selection,sessionToken:token.current,operation:'progress',positionMs,durationMs});
  }
  const streams=result?.streams||[];
  const stream=streams[selected];
  return <main className={styles.page}>
    <nav className={styles.nav}><Link href="/account/tv-sync-test">← TV sync test</Link><span>YMCINEMA</span></nav>
    <header className={styles.header}>
      <div><span className={styles.eyebrow}>PLAYBACK TEST</span>
        <h1>{result?.item?.title||'Test Player'}</h1>
        <p>{result?.profile?result.profile+' · ':''}Play an authorized TV source in the browser and check its real resume position.</p>
      </div>
      {stream?<button onClick={stop} className={styles.secondary}>Stop test</button>:
      <button className={styles.primary} disabled={loading} onClick={start}>{loading?'Finding TV sources…':'Load TV sources'}</button>}
    </header>
    {error&&<p className={styles.alert} role="alert">{error}</p>}
    {!stream&&<section className={styles.empty}><h2>Ready to test</h2>
      <p>Load sources after stopping playback on the TV, then compare the website position to your latest TV snapshot.</p>
      <p>Normal website history and its existing players are unchanged.</p></section>}
    {stream&&<>
      <div className={styles.layout}>
        <div className={styles.main}>
          <BrowserVideo key={stream.url} stream={stream} item={result.item} onSend={sendPosition}/>
        </div>
        <aside className={styles.sources}>
          <h2>Sources <span>{streams.length}</span></h2>
          <p>Browser playback is unverified until you press Play.</p>
          {streams.map((s,i)=><button key={s.label} className={styles.source} data-selected={selected===i}
            aria-pressed={selected===i} onClick={()=>setSelected(i)}>
            <span>{s.label} <strong>{s.quality}</strong></span>
            <small>{formatName[s.format]} · {s.audio.length?s.audio.join(', '):'Audio not specified'}</small>
            <small>{s.subtitleCount?s.subtitleCount+' reported subtitle tracks':'No subtitles reported'}</small>
          </button>)}
          {result.skipped>0&&<p className={styles.note}>{result.skipped} incompatible or unavailable URL candidates skipped.</p>}
        </aside>
      </div>
      <p className={styles.note}>Test data only: the TV Settings confirmation will show the website position. Automatic resume in the normal website and TV players is not enabled yet.</p>
    </>}
  </main>;
}

function BrowserVideo({stream,item,onSend}) {
  const video=useRef(null);
  const attempted=useRef(false),verified=useRef(false),played=useRef(false),sending=useRef(false);
  const [position,setPosition]=useState(0),[duration,setDuration]=useState(NaN);
  const [compatible,setCompatible]=useState(null),[seekVerified,setSeekVerified]=useState(false);
  const [hasPlayed,setHasPlayed]=useState(false);
  const [state,setState]=useState('Loading video metadata…');
  const [failure,setFailure]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const v=video.current;
    if(!v)return;
    let cancelled=false,hls=null;
    async function attach(){
      try{
        if(stream.format==='hls'&&!v.canPlayType('application/vnd.apple.mpegurl')){
          const {default:Hls}=await import('hls.js');
          if(cancelled)return;
          if(!Hls.isSupported())throw new Error('HLS unsupported');
          hls=new Hls({enableWorker:true,backBufferLength:60});
          hls.on(Hls.Events.ERROR,(_,err)=>{
            if(!cancelled&&err.fatal)setFailure('This HLS source failed in your browser. Choose another source.');
          });
          hls.attachMedia(v);
          hls.loadSource(stream.url);
        }else{
          v.src=stream.url;
          v.load();
        }
      }catch{
        if(!cancelled)setFailure('Your browser could not open this format. Try another source.');
      }
    }
    attach();
    return ()=>{
      cancelled=true;
      if(hls)hls.destroy();
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  },[stream.url,stream.format]);

  function checkMetadata(){
    const v=video.current;
    if(!v||!Number.isFinite(v.duration)||v.duration<=0)return;
    const actual=Math.round(v.duration*1000);
    setDuration(actual);
    const same=durationCompatible(item.durationMs,actual);
    setCompatible(same);
    if(!same){
      setState('Different duration — automatic resume blocked. You can still test playback, but sending the position is disabled.');
      return;
    }
    if(!attempted.current)resume();
  }
  function resume(){
    const v=video.current;
    if(!v||!Number.isFinite(v.duration)||!durationCompatible(item.durationMs,Math.round(v.duration*1000)))return;
    if(item.positionMs>=Math.round(v.duration*1000)){
      setState('TV position is beyond this video. Try another source.');return;
    }
    try{
      attempted.current=true;verified.current=false;setSeekVerified(false);
      setState('Seeking to TV position '+fmt(item.positionMs)+'…');
      v.currentTime=item.positionMs/1000;
    }catch{
      attempted.current=false;
      setState('Browser could not seek yet. Press Play, then Resume TV position.');
    }
  }
  function onSeeked(){
    const v=video.current;
    if(!v)return;
    setPosition(Math.round(v.currentTime*1000));
    if(!verified.current&&attempted.current&&Math.abs(v.currentTime*1000-item.positionMs)<=5000){
      verified.current=true;setSeekVerified(true);
      setState('TV resume position reached. Press Play and watch a little before sending the new position.');
    }
  }
  function onPlaying(){
    played.current=true;setHasPlayed(true);setFailure('');
    if(!attempted.current)checkMetadata();
  }
  async function save(){
    if(sending.current)return;
    const v=video.current;
    if(!v||!played.current||!verified.current||v.seeking||!Number.isFinite(v.duration)){
      setMessage('First resume at the TV position and play the video.');return;
    }
    sending.current=true;setBusy(true);setMessage('');
    try{
      const r=await onSend(Math.round(v.currentTime*1000),Math.round(v.duration*1000));
      setMessage('Sent '+fmt(r.reply.positionMs)+' to the TV. Open Settings → Check website reply.');
    }catch(e){setMessage(e.message||'Could not send new position.');}
    finally{sending.current=false;setBusy(false);}
  }
  return <section className={styles.player}>
    <div className={styles.video}>
      <video ref={video} controls playsInline preload="metadata"
        onLoadedMetadata={checkMetadata} onDurationChange={checkMetadata} onCanPlay={checkMetadata}
        onSeeked={onSeeked} onPlaying={onPlaying}
        onTimeUpdate={()=>{if(video.current)setPosition(Math.round(video.current.currentTime*1000));}}
        onError={()=>setFailure('Browser playback failed. Try another source; this stream may require a native player.')}>
        {stream.subtitles.map((sub,i)=><track key={i} kind="subtitles" src={sub.url} srcLang={sub.lang} label={sub.lang.toUpperCase()}/>)}
      </video>
    </div>
    <div className={styles.metrics}>
      <div><small>TV resume</small><strong>{fmt(item.positionMs)}</strong></div>
      <div><small>Website position</small><strong>{fmt(position)}</strong></div>
      <div><small>TV duration</small><strong>{fmt(item.durationMs)}</strong></div>
      <div><small>Website duration</small><strong>{fmt(duration)}</strong></div>
    </div>
    <p className={compatible===false?styles.alert:styles.state} role="status">{failure||state}</p>
    <div className={styles.actions}>
      <button className={styles.secondary} disabled={compatible!==true||!!failure} onClick={resume}>Resume TV position</button>
      <button className={styles.primary} disabled={busy||!hasPlayed||!seekVerified||compatible!==true||!!failure}
        onClick={save}>{busy?'Sending…':'Send current position to TV'}</button>
    </div>
    {message&&<p className={styles.state} role="status">{message}</p>}
  </section>;
}
