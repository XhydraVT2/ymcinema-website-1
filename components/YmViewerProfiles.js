'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { VIEWER_PROFILE_KEY, PROFILE_AVATARS, PROFILE_LIMIT, restoreViewerProfile, profileGateRoute } from '../lib/ym-auth/viewer-profiles.mjs';
import styles from './YmViewerProfiles.module.css';

const avatarNames = {rose:'Ruby', ocean:'Ocean', gold:'Gold', mint:'Jade', violet:'Violet', sunset:'Sunset'};
const avatarSymbols = {rose:'✦', ocean:'◈', gold:'☀', mint:'❋', violet:'☾', sunset:'✺'};
function readSelection() { try { return JSON.parse(sessionStorage.getItem(VIEWER_PROFILE_KEY)); } catch { return null; } }
function clearSelection() { try { sessionStorage.removeItem(VIEWER_PROFILE_KEY); } catch {} }
function saveSelection(userId, profileId) { try { sessionStorage.setItem(VIEWER_PROFILE_KEY, JSON.stringify({ userId, profileId })); } catch {} }
async function request(method = 'GET', body, signal) {
  const response = await fetch('/api/ym-profiles', {
    method, cache:'no-store', credentials:'same-origin', signal,
    ...(body ? {headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Could not load profiles.'), {status:response.status});
  return data;
}
function Avatar({ name, avatar }) {
  return <span className={styles.avatar} data-avatar={avatar} aria-hidden="true">
    <span className={styles.avatarOrbit}/><span className={styles.avatarLetter}>{Array.from(name || '?')[0]?.toLocaleUpperCase()}</span>
    <span className={styles.avatarSymbol}>{avatarSymbols[avatar]}</span>
  </span>;
}
export default function YmViewerProfiles({ enabled, children }) {
  const path = usePathname() || '/';
  const eligible = enabled && profileGateRoute(path);
  const [phase,setPhase] = useState('loading');
  const [account,setAccount] = useState(null);
  const [profiles,setProfiles] = useState([]);
  const [selected,setSelected] = useState(null);
  const [manage,setManage] = useState(false);
  const [editor,setEditor] = useState(null);
  const [pending,setPending] = useState(false);
  const [error,setError] = useState('');
  const [canSkip,setCanSkip] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const timer = useRef(null);
  const forceChoose = useRef(false);
  const activeRequest = useRef(null);

  useEffect(() => {
    if (!enabled) return;
    if (['/welcome','/login','/activate','/reset-password'].includes(path)) {
      clearSelection(); forceChoose.current = false;
      setPhase('loading'); setSelected(null); setAccount(null); setProfiles([]);
    }
  }, [enabled,path]);

  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    setError(''); setCanSkip(false); setPhase('loading');
    request('GET',null,controller.signal).then(data => {
      if (controller.signal.aborted) return;
      const list = Array.isArray(data.profiles) ? data.profiles : [];
      setAccount(data); setProfiles(list);
      const remembered = forceChoose.current ? null : restoreViewerProfile(readSelection(),data.userId,list);
      forceChoose.current = false;
      setSelected(remembered);
      setPhase(remembered ? 'ready' : 'choose');
    }).catch(e => {
      if (controller.signal.aborted) return;
      setError(e.message); setCanSkip(e.status >= 500 || !e.status); setPhase('error');
    });
    return () => controller.abort();
  },[eligible,attempt]);

  useEffect(() => {
    if (!enabled) return;
    function switchProfile() {
      clearSelection(); forceChoose.current = true;
      clearTimeout(timer.current); setSelected(null); setManage(false); setEditor(null);
      setAttempt(v=>v+1); setPhase('loading');
    }
    window.addEventListener('ym-switch-viewer-profile',switchProfile);
    return () => {window.removeEventListener('ym-switch-viewer-profile',switchProfile); clearTimeout(timer.current); activeRequest.current?.abort();};
  },[enabled]);

  function choose(profile) {
    if (phase !== 'choose' || manage || editor) return;
    saveSelection(account.userId,profile.id);
    setSelected(profile); setPhase('welcome');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    timer.current = setTimeout(()=>setPhase('ready'), reduced ? 0 : 850);
  }
  function edit(profile = null) {
    setError('');
    setEditor({id:profile?.id || null, name:profile?.name || '', avatar:profile?.avatar || PROFILE_AVATARS[profiles.length % PROFILE_AVATARS.length]});
  }
  async function save(event) {
    event.preventDefault();
    if (pending || !editor?.name.trim()) return;
    setPending(true); setError('');
    const controller = new AbortController(); activeRequest.current=controller;
    try {
      const {profile} = await request(editor.id ? 'PATCH' : 'POST',editor,controller.signal);
      if(controller.signal.aborted) return;
      setProfiles(prev=>editor.id ? prev.map(p=>p.id===profile.id ? profile : p) : [...prev,profile]);
      setEditor(null);
    } catch(e) { if(!controller.signal.aborted) setError(e.message); }
    finally { if(!controller.signal.aborted) setPending(false); }
  }
  async function remove() {
    if (pending || !editor?.id || !window.confirm('Delete this viewer profile? This will not sign out any devices.')) return;
    setPending(true); setError('');
    const controller = new AbortController(); activeRequest.current=controller;
    try {
      await request('DELETE',{id:editor.id},controller.signal);
      if(controller.signal.aborted) return;
      setProfiles(prev=>prev.filter(p=>p.id!==editor.id));setEditor(null);
    } catch(e) { if(!controller.signal.aborted) setError(e.message); }
    finally { if(!controller.signal.aborted) setPending(false); }
  }
  if (!eligible || ['ready','skip'].includes(phase)) return children;

  return <main className={styles.stage}>
    <div className={styles.light} aria-hidden="true"/>
    <div className={styles.brand}><span aria-hidden="true">✦</span> <b>YM</b>CINEMA</div>
    {phase==='loading' ? <section className={styles.center} role="status"><div className={styles.loader}/><p>Preparing your cinema experience…</p></section>
    : phase==='error' ? <section className={styles.center}><h1>Welcome back.</h1><p role="alert">{error}</p><div className={styles.actions}><button className={styles.primary} onClick={()=>setAttempt(v=>v+1)}>Try again</button>{canSkip&&<button className={styles.secondary} onClick={()=>setPhase('skip')}>Continue without profile</button>}</div><Link className={styles.link} href="/account">My Account</Link></section>
    : phase==='welcome' ? <section className={styles.welcome} role="status"><Avatar name={selected.name} avatar={selected.avatar}/><p>THE MAGIC STARTS HERE</p><h1>Welcome, {selected.name}.</h1><span>Make yourself at home.</span></section>
    : <section className={styles.content} aria-label="Viewer profiles">
      <p className={styles.kicker}>YOUR PERSONAL CINEMA</p>
      <h1>{editor ? (editor.id?'Edit profile':'Create your profile') : manage?'Manage profiles':"Who's watching?"}</h1>
      <p className={styles.subtitle}>{editor?'Make it yours.':manage?'Choose a profile to personalize.':profiles.length?'Choose your profile and enjoy the show.':'Create your first profile to get started.'}</p>
      {editor ? <form className={styles.editor} onSubmit={save}>
        <Avatar name={editor.name} avatar={editor.avatar}/>
        <label htmlFor="viewer-name">Profile name</label><input id="viewer-name" autoFocus autoComplete="off" required maxLength={30} value={editor.name} onChange={e=>setEditor(v=>({...v,name:e.target.value}))} placeholder="Your name" disabled={pending}/>
        <fieldset><legend>Choose an avatar</legend><div className={styles.palette}>{PROFILE_AVATARS.map(avatar=><button key={avatar} type="button" disabled={pending} aria-label={avatarNames[avatar]} aria-pressed={editor.avatar===avatar} data-avatar={avatar} onClick={()=>setEditor(v=>({...v,avatar}))}>{avatarSymbols[avatar]}</button>)}</div></fieldset>
        {error&&<p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}><button className={styles.primary} disabled={pending||!editor.name.trim()} type="submit">{pending?'Saving…':'Save profile'}</button><button className={styles.secondary} disabled={pending} type="button" onClick={()=>{setEditor(null);setError('')}}>Cancel</button></div>
        {editor.id&&<button className={styles.delete} disabled={pending} type="button" onClick={remove}>Delete profile</button>}
      </form> : <>
        <div className={styles.rail}>{profiles.map((profile,i)=><button type="button" className={styles.tile} style={{'--delay':Math.min(i,8)*65+'ms'}} key={profile.id} onClick={()=>manage?edit(profile):choose(profile)} aria-label={(manage?'Edit ':'Watch as ')+profile.name}><Avatar name={profile.name} avatar={profile.avatar}/><span className={styles.name}>{profile.name}</span>{manage&&<span className={styles.editLabel}>Edit profile</span>}</button>)}
          {profiles.length<(account?.profileLimit||PROFILE_LIMIT)&&<button type="button" className={styles.tile} style={{'--delay':Math.min(profiles.length,8)*65+'ms'}} onClick={()=>edit()}><span className={styles.addAvatar} aria-hidden="true">+</span><span className={styles.name}>Add profile</span></button>}
        </div>
        <div className={styles.actions}>{profiles.length>0&&<button className={styles.secondary} onClick={()=>{setManage(v=>!v);setError('')}}>{manage?'Done':'Manage profiles'}</button>}</div>
      </>}
      <p className={styles.foot}>{account?.screenLimit==null?'Unlimited simultaneous screens for your admin membership.':`All profiles share your account’s ${account.screenLimit} simultaneous screen limit.`}</p>
      <Link className={styles.link} href="/account">My Account</Link>
    </section>}
  </main>;
}
