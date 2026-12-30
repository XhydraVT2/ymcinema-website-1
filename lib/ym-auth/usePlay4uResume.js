'use client';
import {useEffect,useRef,useState} from 'react';
import {VIEWER_PROFILE_KEY} from './viewer-profiles.mjs';
import {durationCompatible} from './tv-position-test.mjs';

const ORIGINS={play4u:"https://play4u.org",cinezo:"https://player.cinezo.live",vidzen:"https://vidzen.fun",vidrift:"https://embed.vidrift.net",nxsha:"https://nxsha.space"};
const AUTO_SEEK=new Set(["vidzen","vidrift"]);

export function selectedProfile() {
  try { return JSON.parse(sessionStorage.getItem(VIEWER_PROFILE_KEY))?.profileId || null; }
  catch { return null; }
}
export function usePlay4uResume({key,media,active,frame,provider="play4u"}) {
  const [resume,setResume]=useState(0);
  const [notice,setNotice]=useState('');
  const session=useRef(null);
  const closing=useRef(Promise.resolve());
  const [manualTarget,setManualTarget]=useState(0);
  const loadGeneration=useRef(0);
  function readRecord(profileId) {
    return fetch('/api/ym-progress?'+new URLSearchParams({profileId,key}),{
      cache:'no-store',signal:AbortSignal.timeout(5000)
    }).then(async r=>{if(!r.ok)throw Error('Resume unavailable');return (await r.json()).record;});
  }
  function resumeTime(row) {
    const p=row?.payload;
    return !row?.deleted && p?.position>=30000 && (!p.duration || (p.position<p.duration*.95 && p.duration-p.position>30000))
      ? Math.floor(p.position/1000):0;
  }
  useEffect(()=>{
    const generation=++loadGeneration.current;
    const profileId=selectedProfile();
    setResume(0);setNotice('');setManualTarget(0);
    if(!profileId)return;
    readRecord(profileId).then(row=>{
      if(generation===loadGeneration.current) setResume(resumeTime(row));
    }).catch(()=>{});
    return ()=>{loadGeneration.current++;};
  },[key]);
  async function prepare(fromStart=false,nextProvider="play4u") {
    close();
    await closing.current;
    const profileId=selectedProfile();
    setManualTarget(0);
    if(!profileId) return 0;
    try {
      const row=await readRecord(profileId);
      if(selectedProfile()!==profileId)return 0;
      const seconds=resumeTime(row);
      const incomingTv=(!row?.deleted&&row?.payload?.media?.syncOrigin==='tv');
      const target=(nextProvider!=="play4u" || incomingTv) && !fromStart ? seconds : 0;
      const s={profileId,key,media,provider:nextProvider,target,savedTvDuration:row?.payload?.media?.syncOrigin==='tv'&&!row.deleted?Number(row.payload.duration):0,startAt:fromStart?0:seconds>0?seconds:null,seekRetry:false,duration:null,revision:row?.revision||0,last:null,busy:false,disabled:false,queued:false,closed:false};
      session.current=s;
      setNotice(nextProvider==="play4u"&&target>0 ? `Resume at ${Math.floor(target/60)} min ${target%60} sec. If Watch 1 does not seek automatically, seek to that time manually; your TV progress is protected.` : '');
      setManualTarget(target);
      setResume(seconds);
      return fromStart?0:seconds;
    } catch {setNotice('Resume sync temporarily unavailable.');return 0;}
  }
  function flush(s=session.current,force=false) {
    if(!s || s.disabled || !s.latest || selectedProfile()!==s.profileId)return;
    if(s.busy){if(force)s.queued=true;return s.pending;}
    const {position,duration}=s.latest;
    if(position<=0 || (s.last!==null && Math.abs(position-s.last)<1000))return;
    s.busy=true;
    const body={profileId:s.profileId,key:s.key,media:s.media,revision:s.revision,
      mutationId:crypto.randomUUID(),position,duration};
    s.pending=fetch('/api/ym-progress',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),keepalive:true,cache:'no-store',signal:AbortSignal.timeout(6000)})
      .then(async r=>{
        const data=await r.json();
        if(!r.ok){
          if(r.status===409 || r.status===403){s.disabled=true;if(session.current===s)setNotice('Resume sync paused. Reopen playback to refresh.');}
          else if(session.current===s)setNotice('Resume sync temporarily unavailable.');
          return;
        }
        s.revision=data.revision;s.last=position;
        if(session.current===s || (s.closed && !session.current)){setResume(data.deleted?0:Math.floor(position/1000));setNotice('');}
      }).catch(()=>{if(session.current===s)setNotice('Resume sync temporarily unavailable.');})
      .finally(()=>{
        s.busy=false;
        if(s.queued){s.queued=false;return flush(s,true);}
      });
    return s.pending;
  }
  function close(s=session.current) {
    if(!s || s.closed)return closing.current;
    s.closed=true;
    if(session.current===s)session.current=null;
    closing.current=Promise.resolve(flush(s,true));
    return closing.current;
  }
  function send(s,message) {
    if(s && !s.closed && session.current===s && ORIGINS[s.provider]) {
      frame.current?.contentWindow?.postMessage(message,ORIGINS[s.provider]);
    }
  }
  function onPlayerLoad() {
    const s=session.current;
    if(!s || s.provider!==provider || s.key!==key)return;
    if(provider==="vidrift"){
      if(s.startAt!==null)send(s,{type:"vidrift:resume",currentTime:s.startAt});
      send(s,{type:"vidrift:get-state"});
    }else if(provider==="vidzen")send(s,{command:"getStatus"});
    else if(provider==="nxsha")send(s,{type:"nxsha:subscribe",version:1,historyId:`ym:${s.key}`});
  }

  function durationMatches(s,durationSeconds){
    if(s.savedTvDuration>0 && !durationCompatible(s.savedTvDuration,Math.round(durationSeconds*1000))){
      s.disabled=true;s.latest=null;
      setNotice('This source has a different video length from the TV. Shared progress is protected; choose a matching source or remove the saved position to start a new version.');
      return false;
    }
    return !s.disabled;
  }

  // Nxsha's documented raw watch-history bridge. No third-party SDK,
  // access token, profile ID or private account data is passed to the player.
  function handleNxsha(s,data){
    if(data.type!=="nxsha:history" || data.version!==1 || data.historyId!==`ym:${s.key}`)return;
    const [kind,id,season,episode]=s.key.split(':');
    const m=data.media;
    if(!m || m.type!==kind || String(m.id)!==id ||
      (kind==="tv" && (Number(m.season)!==Number(season) || Number(m.episode)!==Number(episode))))return;
    const sid=data.sessionId, seq=data.sequence;
    if(typeof sid!=="string" || !sid || sid.length>128 || !Number.isSafeInteger(seq) || seq<0)return;
    if(!["ready","progress","play","pause","seeked","ended","unsupported"].includes(data.event))return;

    // A different ready session can result from a provider fallback or reload.
    // A delayed packet from a retired session must never overwrite progress.
    if(s.nxSession!==sid){
      if(data.event!=="ready" && data.event!=="unsupported")return;
      s.nxRetired ??= new Set();
      if(s.nxRetired.has(sid))return;
      if(s.nxSession)s.nxRetired.add(s.nxSession);
      s.nxSession=sid;s.nxSeq=-1;s.nxSeekSent=false;
      if(s.latest && s.target===0)s.target=Math.floor(s.latest.position/1000);
    }
    if(seq<=s.nxSeq)return;
    s.nxSeq=seq;

    if(data.event==="unsupported"){
      s.nxSeekSent=false;
      setNotice("This Watch 5 server does not expose a timeline. Saved progress is protected; try another server or Watch source.");
      return;
    }
    if(data.event==="ready"){
      if(data.capabilities?.progress!==true)return;
      setNotice('');
      const target=s.target || (s.startAt===0 && !s.latest ? 0 : null);
      if(target!==null && data.capabilities?.seek===true && !s.nxSeekSent){
        s.nxSeekSent=true;
        send(s,{type:"nxsha:seek",version:1,historyId:`ym:${s.key}`,sessionId:sid,currentTime:target});
      }
      return;
    }
    if(data.capabilities?.progress!==true)return;
    const p=data.playback;
    const currentTime=p?.currentTime,duration=p?.duration;
    if(!Number.isFinite(currentTime)||!Number.isFinite(duration)||currentTime<0||duration<=0||duration>999999999||currentTime>duration+1)return;
    if(!durationMatches(s,duration))return;
    if(s.target){
      if(Math.abs(currentTime-s.target)>15)return;
      s.target=0;setManualTarget(0);
    }
    s.latest={position:Math.round(currentTime*1000),duration:Math.round(duration*1000)};
    if(p.paused===true || p.ended===true || ["pause","seeked","ended"].includes(data.event))flush(s,true);
  }

  useEffect(()=>{
    if(!active)return;
    const bound=session.current;
    const expectedOrigin=ORIGINS[provider];
    function onMessage(event) {
      if(event.origin!==expectedOrigin || event.source!==frame.current?.contentWindow)return;
      let data=event.data;
      if(typeof data==='string'){if(data.length>20000)return;try{data=JSON.parse(data);}catch{return;}}
      if(!data || typeof data!=='object')return;
      const names=[data.event,data.type,data.name,data.action,data.method];
      const s=session.current;
      if(!s || s!==bound || s.closed || s.key!==key || s.provider!==provider || selectedProfile()!==s.profileId)return;
      if(provider==="nxsha"){
        handleNxsha(s,data);
        return;
      }
      const fields={};
      const containers=[data,data.data,data.payload,data.detail,data.value];
      for(const c of containers){
        if(!c || typeof c!=='object')continue;
        for(const k of ['currentTime','duration','paused','playing','eventType','event','tmdbId','mediaId','mediaType','season','episode']) {
          if(c[k]!==null && c[k]!==undefined && ['number','boolean','string'].includes(typeof c[k]))fields[k]=c[k];
        }
      }
      const [kind,id,season,episode]=s.key.split(':');
      const mediaId=fields.tmdbId ?? (provider==="vidzen"?fields.mediaId:undefined);
      if(mediaId!==undefined && /^\d+$/.test(String(mediaId)) && String(mediaId)!==id)return;
      if(fields.mediaType && ['movie','tv'].includes(fields.mediaType) && fields.mediaType!==kind)return;
      if(kind==="tv" && ((fields.season!=null && Number(fields.season)!==Number(season)) ||
        (fields.episode!=null && Number(fields.episode)!==Number(episode))))return;

      const vidzenEvents=['timeupdate','play','pause','seeked','ended','playerstatus'];
      const vidriftEvents=['vidrift:progress','vidrift:paused','vidrift:unpaused','vidrift:state','vidrift:ended'];
      const accepted=provider==="play4u"?names.includes('PLAYER_EVENT'):
        provider==="cinezo"?names.includes('WATCH_PROGRESS')||names.includes('PLAYER_EVENT'):
        provider==="vidzen"?names.includes('PLAYER_EVENT')||names.some(n=>vidzenEvents.includes(n)):
        provider==="vidrift"?names.some(n=>vidriftEvents.includes(n)):false;
      if(!accepted)return;
      const {currentTime,paused,eventType}=fields;
      if(typeof fields.duration==='number' && Number.isFinite(fields.duration) && fields.duration>0 && fields.duration<=999999999)s.duration=fields.duration;
      const duration=provider==="vidzen" || provider==="vidrift"?s.duration:fields.duration;
      if(!Number.isFinite(currentTime)||!Number.isFinite(duration)||currentTime<0||duration<=0||duration>999999999||currentTime>duration+1)return;
      if(!durationMatches(s,duration))return;
      // Protect shared progress until the requested position is acknowledged.
      if(s.target){
        const reached=(provider==="cinezo"||provider==="play4u")?currentTime>=s.target-15:Math.abs(currentTime-s.target)<=15;
        if(!reached){
          const isProgress=provider==="vidzen" ? names.includes('timeupdate') || fields.event==='timeupdate' || eventType==='timeupdate' || names.includes('PLAYER_EVENT') :
            provider==="vidrift" && names.includes('vidrift:progress');
          if(AUTO_SEEK.has(provider) && isProgress && !s.seekRetry){
            s.seekRetry=true;
            if(provider==="vidzen")send(s,{command:"seek",time:s.target});
            if(provider==="vidrift")send(s,{type:"vidrift:resume",currentTime:s.target});
          }
          return;
        }
        s.target=0;
        setManualTarget(0);
        setNotice('');
      }
      s.latest={position:Math.round(currentTime*1000),duration:Math.round(duration*1000)};
      if(paused===true || [eventType,fields.event,...names].some(n=>["pause","seeked","ended","vidrift:paused","vidrift:ended"].includes(n)))flush(s,true);
    }
    const timer=setInterval(()=>flush(bound),10000);
    const hide=()=>{if(document.visibilityState==='hidden')flush(bound,true);};
    const leave=()=>flush(session.current,true);
    window.addEventListener('message',onMessage);
    if(provider==="nxsha" && bound)send(bound,{type:"nxsha:subscribe",version:1,historyId:`ym:${bound.key}`});
    window.addEventListener('pagehide',leave);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      clearInterval(timer);window.removeEventListener('message',onMessage);
      window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',hide);
      close(bound);
    };
  },[active,key,provider]);
  return {resume,notice,manualTarget,prepare,close,onPlayerLoad};
}
