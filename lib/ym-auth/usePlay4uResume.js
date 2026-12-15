'use client';
import {useEffect,useRef,useState} from 'react';
import {VIEWER_PROFILE_KEY} from './viewer-profiles.mjs';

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
      const target=nextProvider==="cinezo" && !fromStart ? seconds : 0;
      const s={profileId,key,media,provider:nextProvider,target,revision:row?.revision||0,last:null,busy:false,disabled:false,queued:false,closed:false};
      session.current=s;
      setNotice('');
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
  useEffect(()=>{
    if(!active)return;
    const bound=session.current;
    const expectedOrigin=provider==="cinezo"?"https://player.cinezo.live":"https://play4u.org";
    function onMessage(event) {
      if(event.origin!==expectedOrigin || event.source!==frame.current?.contentWindow)return;
      let data=event.data;
      if(typeof data==='string'){if(data.length>20000)return;try{data=JSON.parse(data);}catch{return;}}
      if(!data || typeof data!=='object')return;
      const names=[data.event,data.type,data.name,data.action,data.method];
      if(!names.includes('PLAYER_EVENT') && !(provider==="cinezo" && names.includes('WATCH_PROGRESS')))return;
      const s=session.current;
      if(!s || s!==bound || s.closed || s.key!==key || s.provider!==provider || selectedProfile()!==s.profileId)return;
      const fields={};
      for(const c of [data,data.data,data.payload,data.detail,data.value]){
        if(!c || typeof c!=='object')continue;
        for(const k of ['currentTime','duration','paused','eventType'])if(typeof c[k]==='number' || typeof c[k]==='boolean' || (k==='eventType' && typeof c[k]==='string'))fields[k]=c[k];
      }
      const {currentTime,duration,paused,eventType}=fields;
      if(!Number.isFinite(currentTime)||!Number.isFinite(duration)||currentTime<0||duration<=0||duration>999999999||currentTime>duration+1)return;
      // Cinezo does not support documented incoming resume. Preserve saved
      // progress until the viewer reaches their saved point or explicitly restarts.
      if(s.target){
        if(currentTime<s.target-15)return;
        s.target=0;
        setManualTarget(0);
      }
      s.latest={position:Math.round(currentTime*1000),duration:Math.round(duration*1000)};
      if(paused===true || (provider==="cinezo" && ["pause","seeked","ended"].includes(eventType)))flush(s,true);
    }
    const timer=setInterval(()=>flush(bound),10000);
    const hide=()=>{if(document.visibilityState==='hidden')flush(bound,true);};
    const leave=()=>flush(session.current,true);
    window.addEventListener('message',onMessage);
    window.addEventListener('pagehide',leave);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      clearInterval(timer);window.removeEventListener('message',onMessage);
      window.removeEventListener('pagehide',leave);document.removeEventListener('visibilitychange',hide);
      close(bound);
    };
  },[active,key,provider]);
  return {resume,notice,manualTarget,prepare,close};
}
