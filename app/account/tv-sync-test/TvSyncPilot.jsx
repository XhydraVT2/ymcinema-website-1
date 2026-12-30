'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import styles from './pilot.module.css';

const path = '/api/ym-auth/tv-sync-test';
const time = ms => {
  const s = Math.floor(Number(ms||0)/1000);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
};
export default function TvSyncPilot() {
  const [data,setData] = useState(null);
  const [profile,setProfile] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const snapshot = data?.snapshots?.find(s=>s.profile_id===profile);
  async function load() {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(path,{cache:'no-store'});
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'Test unavailable');
      setData(result);
      setProfile(prev=>result.profiles.some(p=>p.id===prev)?prev:result.profiles[0]?.id||'');
      setMessage('Website connection verified.');
    } catch(e) {setMessage(e.message || 'Unable to connect');}
    finally {setBusy(false);}
  }
  useEffect(()=>{load();},[]);
  async function action(operation,key) {
    if (!profile || busy) return;
    setBusy(true); setMessage('');
    try {
      const r = await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({operation,profileId:profile,snapshotId:snapshot?.snapshot_id,key})});
      const result=await r.json();
      if (!r.ok || !result.ok) throw new Error(result.error || 'Test failed');
      await load();
      setMessage(operation==='reply'?'Reply sent. On your TV choose Check website reply.':'Test snapshot cleared.');
    } catch(e) {setMessage(e.message || 'Test request failed');}
    finally {setBusy(false);}
  }
  const progress = snapshot?.payload?.progress || [];
  const watchlist = snapshot?.payload?.watchlist || [];
  return <main className={styles.page}>
    <Link href="/account" className={styles.back}>← Account</Link>
    <header className={styles.header}><div><span className={styles.brand}>YMCINEMA</span><h1>TV sync test</h1>
      <p>Verify resume positions and saved titles between your TV and website. Send a fresh TV snapshot before playing. The test is separate from normal watch history.</p></div>
      <button className={styles.primary} onClick={load} disabled={busy}>{busy?'Connecting…':'Test website sync'}</button></header>
    <div className={styles.panel}>
      <label htmlFor="test-profile">Website profile</label>
      <select id="test-profile" value={profile} onChange={e=>setProfile(e.target.value)} disabled={busy}>
        {data?.profiles?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {message && <p role="status">{message}</p>}
      {!snapshot && <p>Open Settings → YMCINEMA Account on your TV and select “Send website sync test”, then refresh here.</p>}
      {snapshot && <><p className={styles.timestamp}>Last TV snapshot: {new Date(snapshot.updated_at).toLocaleString()}</p>
        <div className={styles.columns}>
          <section><h2>Continue watching <span>{progress.length}</span></h2>
            {progress.length===0 && <p>No in-progress titles in this profile yet. Watch part of a movie on your TV first.</p>}
            {progress.map(item=><article key={item.key} className={styles.item}>
              <strong>{item.title}</strong>
              <small>{item.kind==='tv'?('S'+item.season+' · E'+item.episode):'Movie'} · {time(item.positionMs)} / {time(item.durationMs)}</small>
              <progress value={item.positionMs} max={item.durationMs}/>
              <Link href={{pathname:'/account/tv-player-test',query:{profileId:profile,snapshotId:snapshot.snapshot_id,key:item.key}}}
                className={styles.primary} style={{display:'block',padding:'11px 14px',borderRadius:9,color:'#fff',textDecoration:'none',fontWeight:700}}>
                ▶ Watch — Test Player
              </Link>
              <button disabled={busy} onClick={()=>action('reply',item.key)}>Send resume position back to TV</button>
            </article>)}
          </section>
          <section><h2>Watchlist <span>{watchlist.length}</span></h2>
            {!watchlist.length && <p>No saved titles in this profile yet.</p>}
            {watchlist.map(item=><article key={item.key} className={styles.item}><strong>{item.title}</strong><small>{item.kind==='tv'?'Series':'Movie'}</small></article>)}
          </section>
        </div>
        {snapshot.reply && <p role="status">Last website reply: {snapshot.reply.title} · {time(snapshot.reply.positionMs)}</p>}
        <button className={styles.secondary} disabled={busy} onClick={()=>action('clear')}>Clear test snapshot</button>
      </>}
    </div>
  </main>;
}
