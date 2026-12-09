'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {ymSignOutAndReleaseSlot} from '../lib/ym-auth/signout';
import {registerYmBrowserAtSignIn} from '../lib/ym-auth/browser-device';

const request=async(method,url,body)=>{
  const response=await fetch(url,{method,headers:{'Content-Type':'application/json'},
    cache:'no-store',credentials:'same-origin',...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data?.ok===false)throw new Error(data?.error||'Request failed');
  return data;
};

export default function YmDeviceManager({userId}) {
  const router=useRouter();
  const [devices,setDevices]=useState([]),[limit,setLimit]=useState(null);
  const [currentDevice,setCurrentDevice]=useState(null);
  const [unlimited,setUnlimited]=useState(false);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);

  async function refresh(){
    const result=await request('GET','/api/ym-auth/devices');
    setDevices(result.devices||[]);
    setLimit(result.max_devices);
    setUnlimited(result.unlimited === true);
    setCurrentDevice(result.current_device_id||null);
  }
  useEffect(()=>{refresh().catch(e=>setMessage(e.message));},[userId]);

  // Only an explicit registration action or password sign-in can claim a slot;
  // merely displaying My Account must never silently reactivate a signed-out browser.
  async function register(){
    setBusy(true);setMessage('');
    try{
      const r=await registerYmBrowserAtSignIn(userId);
      await refresh();
      setMessage(r.existing?'This browser is verified.':'This browser is registered.');
    }catch(e){setMessage(e.message)}finally{setBusy(false)}
  }

  async function signOutDevice(device){
    const isCurrent=device.id===currentDevice;
    if(!confirm(isCurrent
      ? 'Sign out this browser? Its device slot will be freed automatically.'
      : 'Sign out that browser and free its device slot? It will stop being authorized.')) return;
    setBusy(true);setMessage('');
    try{
      if(isCurrent){
        await ymSignOutAndReleaseSlot();
        router.replace('/login');router.refresh();
      }else{
        await request('DELETE','/api/ym-auth/devices',{device_id:device.id});
        await refresh();
        setMessage('Device signed out. Its slot is now available.');
      }
    }catch(e){setMessage(e.message||'Unable to sign out device.')}
    finally{setBusy(false)}
  }

  const active=devices.filter(d=>!d.revoked_at&&!d.released_at);
  const signedOut=devices.filter(d=>!d.revoked_at&&!!d.released_at);
  const revoked=devices.filter(d=>!!d.revoked_at);
  const seenDate=date=>date?new Date(date).toLocaleString():'Not available';
  const currentRecord=devices.find(d=>d.id===currentDevice);

  return <section className="ym-access-card">
    <div className="ym-access-header"><h2>My Devices</h2>
      <span>{active.length}{unlimited?' / Unlimited':limit!==null?` / ${limit}`:''} signed in</span>
    </div>
    <p>Each signed-in browser occupies one slot. Signing out frees a slot automatically; your device history remains visible.</p>
    <div className="ym-access-actions">
      {(!currentDevice || (currentRecord?.released_at && !currentRecord.revoked_at)) && <button disabled={busy} onClick={register}>Register This Browser</button>}
      <button disabled={busy} onClick={()=>refresh().catch(e=>setMessage(e.message))}>Refresh List</button>
    </div>
    {currentRecord?.released_at&&!currentRecord.revoked_at&&
      <p className="ym-access-message">This browser was signed out. Select Register This Browser to reclaim an available slot.</p>}
    {!unlimited && limit!==null && active.length>=limit && (!currentRecord || currentRecord.released_at) &&
      <p className="ym-access-message">All device slots are in use. Sign out an old or unused browser below, then select Register This Browser.</p>}
    <div className="ym-access-list">
      <h3>Signed-in devices</h3>
      {active.length===0&&<p>No active devices.</p>}
      {active.map(d=><div key={d.id} className="ym-access-device">
        <div><strong>{d.device_name}{d.id===currentDevice?' (This browser)':''}</strong>
          <small>Last verified: {seenDate(d.last_seen_at)}</small></div>
        <button disabled={busy} onClick={()=>signOutDevice(d)}>Sign out</button>
      </div>)}
      <h3>Previously used devices</h3>
      {signedOut.length===0&&revoked.length===0&&<p>No device history yet.</p>}
      {signedOut.map(d=><div key={d.id} className="ym-access-device">
        <div><strong>{d.device_name} — Signed out</strong>
          <small>Signed out: {seenDate(d.released_at)}</small></div>
        <span>Slot free</span>
      </div>)}
      {revoked.map(d=><div key={d.id} className="ym-access-device">
        <div><strong>{d.device_name} — Blocked by administrator</strong>
          <small>Blocked: {seenDate(d.revoked_at)}</small></div>
        <span>Contact admin</span>
      </div>)}
    </div>
    {message&&<p role="status" className="ym-access-message">{message}</p>}
  </section>;
}
