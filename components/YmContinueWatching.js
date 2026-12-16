'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import Image from 'next/image';
import PlayIcon from './PlayIcon';
import CarouselRail from './CarouselRail';
import SpotlightCard from './SpotlightCard';
import Reveal from './Reveal';
import { selectedProfile } from '../lib/ym-auth/usePlay4uResume';

function watchedLabel(position){
  const minutes=Math.max(0,Math.floor((Number(position)||0)/60000));
  const h=Math.floor(minutes/60),m=minutes%60;
  return h? `${h}h ${String(m).padStart(2,"0")}m watched` : `${m} min watched`;
}
export default function YmContinueWatching(){
  const [list,setList]=useState({profileId:null,records:[]});
  const [removing,setRemoving]=useState({});
  const [notice,setNotice]=useState('');
  const sequence=useRef(0);
  const refreshRef=useRef(null);
  const pending=useRef(new Set());
  const records=list.records;
  async function remove(r,title){
    const profileId=list.profileId;
    if(!profileId || selectedProfile()!==profileId)return;
    const operation=profileId+':'+r.record_key;
    if(pending.current.has(operation))return;
    if(!window.confirm(`Remove "${title}" from Continue Watching? Its saved playback position will be cleared on all devices for this profile.`))return;
    pending.current.add(operation);
    setRemoving(prev=>({...prev,[operation]:true}));
    setNotice('');
    try{
      const response=await fetch('/api/ym-progress',{
        method:'DELETE',headers:{'Content-Type':'application/json'},cache:'no-store',
        body:JSON.stringify({profileId,key:r.record_key,revision:r.revision,mutationId:crypto.randomUUID()})
      });
      const data=await response.json();
      if(selectedProfile()!==profileId)return;
      if(!response.ok || data.deleted!==true){
        setNotice(data.error||'Could not remove this title. Try again.');
        refreshRef.current?.();
        return;
      }
      // Cancel any GET that started before the removal committed.
      sequence.current++;
      setList(prev=>prev.profileId===profileId?{...prev,records:prev.records.filter(row=>row.record_key!==r.record_key)}:prev);
      refreshRef.current?.();
    }catch{
      if(selectedProfile()===profileId)setNotice('Could not remove this title. Try again.');
    }finally{
      pending.current.delete(operation);
      setRemoving(prev=>{const next={...prev};delete next[operation];return next;});
    }
  }
  useEffect(()=>{
    let disposed=false;
    async function refresh(){
      const n=++sequence.current,profileId=selectedProfile();
      if(!profileId){setList({profileId:null,records:[]});return;}
      setList(prev=>prev.profileId===profileId?prev:{profileId,records:[]});
      try{
        const r=await fetch('/api/ym-progress?'+new URLSearchParams({profileId}),{cache:'no-store'});
        const data=await r.json();
        if(!disposed && n===sequence.current && selectedProfile()===profileId && r.ok)setList({profileId,records:data.records||[]});
      }catch{/* Keep the last successful history during a temporary network error. */}
    }
    refreshRef.current=refresh;
    refresh();
    // Profile selection may be restored after the first Home render.
    const timer=setInterval(refresh,20000);
    const visibility=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',visibility);
    const retry=setTimeout(refresh,1500);
    return ()=>{disposed=true;refreshRef.current=null;clearTimeout(retry);clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visibility);};
  },[]);
  if(!records.length && !notice)return null;
  return <section className="sec" aria-label="Continue watching">
    <Reveal className="reveal-section-head">
      <div className="sec-head"><h2>Continue Watching</h2></div>
    </Reveal>
    {notice && <p role="status">{notice}</p>}
    {records.length>0 && <CarouselRail label="Continue Watching">
      {records.map(r=>{
        const [kind,id,season,episode]=r.record_key.split(':');
        const {media,position,duration}=r.payload;
        const path=media?.backdropPath||media?.posterPath;
        const src=typeof path==='string' && /^\/[a-zA-Z0-9_.-]+$/.test(path)?'https://image.tmdb.org/t/p/w500'+path:null;
        const progress=duration>0?Math.min(100,Math.max(0,position/duration*100)):0;
        const href=`/watch/${kind}/${id}`+(kind==='tv'?`?season=${season}&episode=${episode}`:'');
        const title=media?.title||'Untitled';
        const busy=!!removing[list.profileId+':'+r.record_key];
        return <Reveal key={r.record_key} className="reveal-card">
          <SpotlightCard>
            <Link href={href} className="wcard premium-card" aria-label={`Resume ${title}${kind==='tv'?`, season ${season}, episode ${episode}`:''}`}>
              <div className="thumb">
                <span className="glass-sheen" aria-hidden="true"/>
                <span className="glass-play" aria-hidden="true"><PlayIcon/></span>
                {src ? <Image src={src} alt={title} fill sizes="(max-width: 700px) 80vw, 370px"/> :
                  <div className="noimg">{title.slice(0,1)}</div>}
                <div role="progressbar" aria-label="Watched" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}
                  style={{position:'absolute',bottom:0,left:0,right:0,height:4,background:'#ffffff40',zIndex:7,pointerEvents:'none'}}>
                  <div style={{height:'100%',width:progress+'%',background:'#ed315c'}}/>
                </div>
              </div>
              <div className="wt">{title}</div>
              <div className="wm"><span>{kind==='tv'?`S${season} · E${episode} · `:''}{watchedLabel(position)}</span></div>
            </Link>
            <button type="button"
              aria-label={`Remove ${title}${kind==='tv'?`, season ${season}, episode ${episode}`:''} from Continue Watching`}
              title="Remove from Continue Watching" disabled={busy}
              onClick={()=>remove(r,title)}
              style={{position:'absolute',top:8,right:8,zIndex:15,display:'grid',placeItems:'center',width:40,height:40,borderRadius:'50%',border:'1px solid #ffffff60',background:'#101116dc',color:'#fff',cursor:busy?'wait':'pointer',fontSize:26,lineHeight:1,fontFamily:'Arial,sans-serif',padding:0,boxShadow:'0 3px 12px #0005',opacity:busy ? 0.65 : 1}}>
              {busy?'…':'×'}
            </button>
          </SpotlightCard>
        </Reveal>;
      })}
    </CarouselRail>}
  </section>;
}
