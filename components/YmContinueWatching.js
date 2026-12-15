'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import Image from 'next/image';
import PlayIcon from './PlayIcon';
import CarouselRail from './CarouselRail';
import SpotlightCard from './SpotlightCard';
import Reveal from './Reveal';
import { selectedProfile } from '../lib/ym-auth/usePlay4uResume';

export default function YmContinueWatching(){
  const [records,setRecords]=useState([]);
  useEffect(()=>{
    let sequence=0;
    let disposed=false;
    async function refresh(){
      const n=++sequence,profileId=selectedProfile();
      if(!profileId){setRecords([]);return;}
      try{
        const r=await fetch('/api/ym-progress?'+new URLSearchParams({profileId}),{cache:'no-store'});
        const data=await r.json();
        if(!disposed && n===sequence && selectedProfile()===profileId)setRecords(r.ok?data.records||[]:[]);
      }catch{if(!disposed && n===sequence)setRecords([]);}
    }
    refresh();
    // Profile selection may be restored after the first Home render.
    const timer=setInterval(refresh,20000);
    const visibility=()=>{if(document.visibilityState==='visible')refresh();};
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',visibility);
    const retry=setTimeout(refresh,1500);
    return ()=>{disposed=true;clearTimeout(retry);clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visibility);};
  },[]);
  if(!records.length)return null;
  return <section className="sec" aria-label="Continue watching">
    <Reveal className="reveal-section-head">
      <div className="sec-head"><h2>Continue Watching</h2></div>
    </Reveal>
    <CarouselRail label="Continue Watching">
      {records.map(r=>{
        const [kind,id,season,episode]=r.record_key.split(':');
        const {media,position,duration}=r.payload;
        const path=media?.backdropPath||media?.posterPath;
        const src=typeof path==='string' && /^\/[a-zA-Z0-9_.-]+$/.test(path)?'https://image.tmdb.org/t/p/w500'+path:null;
        const progress=duration>0?Math.min(100,Math.max(0,position/duration*100)):0;
        const href=`/watch/${kind}/${id}`+(kind==='tv'?`?season=${season}&episode=${episode}`:'');
        const title=media?.title||'Untitled';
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
              <div className="wm"><span>{kind==='tv'?`S${season} · E${episode} · `:''}{Math.floor(position/60000)} min watched</span></div>
            </Link>
          </SpotlightCard>
        </Reveal>;
      })}
    </CarouselRail>
  </section>;
}
