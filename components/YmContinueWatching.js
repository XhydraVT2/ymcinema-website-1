'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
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
  return <section style={{margin:'24px 0 32px'}} aria-label="Continue watching">
    <h2 style={{fontSize:24,marginBottom:14}}>Continue Watching</h2>
    <div style={{display:'flex',overflowX:'auto',gap:16,paddingBottom:12}}>
      {records.map(r=>{
        const [kind,id,season,episode]=r.record_key.split(':');
        const {media,position,duration}=r.payload;
        const path=media?.backdropPath||media?.posterPath;
        const src=typeof path==='string' && /^\/[a-zA-Z0-9_.-]+$/.test(path)?'https://image.tmdb.org/t/p/w500'+path:null;
        const progress=duration>0?Math.min(100,Math.max(0,position/duration*100)):0;
        const href=`/watch/${kind}/${id}`+(kind==='tv'?`?season=${season}&episode=${episode}`:'');
        return <Link key={r.record_key} href={href} style={{flex:'0 0 clamp(180px,24vw,280px)',color:'inherit',textDecoration:'none'}}>
          <div style={{position:'relative',overflow:'hidden',borderRadius:12,aspectRatio:'16 / 9',background:'#24242d'}}>
            {src&&<img src={src} alt="" loading="lazy" style={{width:'100%',height:'100%',objectFit:'cover'}}/>}
            <div style={{position:'absolute',bottom:0,left:0,right:0,height:4,background:'#ffffff40'}}><div style={{height:'100%',width:progress+'%',background:'#ed315c'}}/></div>
          </div>
          <div style={{fontWeight:650,marginTop:8}}>{media?.title||'Untitled'}</div>
          <div style={{fontSize:13,opacity:.75}}>{kind==='tv'?`S${season} · E${episode} · `:''}{Math.floor(position/60000)} min watched</div>
        </Link>;
      })}
    </div>
  </section>;
}
