'use client';
import {useEffect,useState} from 'react';

const newToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const request=async(method,url,body)=>{
  const response=await fetch(url,{method,headers:{'Content-Type':'application/json'},cache:'no-store',
    ...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if(!response.ok||data?.ok===false)throw new Error(data?.error||'Request failed');
  return data;
};
export default function YmDeviceManager({userId}) {
  const key=`ymcinema-device-${userId}`;
  const [devices,setDevices]=useState([]),[limit,setLimit]=useState(null),[deviceId,setDeviceId]=useState('');
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  async function refresh(){
    const r = await request('GET','/api/ym-auth/devices');
    setDevices(r.devices||[]); setLimit(r.max_devices);
  }
  useEffect(()=>{refresh().catch(e=>setMessage(e.message));},[userId]);
  async function register(){
    setBusy(true);setMessage('');
    try {
      let token=localStorage.getItem(key);
      if(!token){token=newToken();localStorage.setItem(key,token);}
      const name=(navigator.userAgentData?.platform||navigator.platform||'Browser')+' browser';
      const r=await request('POST','/api/ym-auth/devices',{token,name});
      setDeviceId(r.device_id);
      await refresh();setMessage(r.existing?'This browser was already registered.':'This browser is now registered.');
    }catch(e){setMessage(e.message)}finally{setBusy(false)}
  }
  useEffect(()=>{
    let active=true;
    async function loadCurrent(){
      const token=localStorage.getItem(key);if(!token)return;
      try {
        const r=await request('POST','/api/ym-auth/devices',{token,name:'Web browser'});
        if(active){setDeviceId(r.device_id);await refresh();}
      }catch{/* User can click Register to see the reason. */}
    }
    loadCurrent();return()=>{active=false};
  },[userId]);
  async function revoke(id){
    if(!confirm('Remove this device? You will need to register again to use it.'))return;
    setBusy(true);setMessage('');
    try{
      await request('DELETE','/api/ym-auth/devices',{device_id:id});
      if(id===deviceId){localStorage.removeItem(key);setDeviceId('');}
      await refresh();setMessage('Device revoked.');
    }catch(e){setMessage(e.message)}finally{setBusy(false)}
  }
  return <section className="ym-access-card">
    <div className="ym-access-header"><h2>My Devices</h2><span>{devices.filter(d=>!d.revoked_at).length}{limit!==null?` / ${limit}`:''} registered</span></div>
    <p>See your registered browsers and remove a device you no longer use.</p>
    <div className="ym-access-actions">
      <button disabled={busy} onClick={register}>{deviceId?'Refresh This Device':'Register This Browser'}</button>
      <button disabled={busy} onClick={()=>refresh().catch(e=>setMessage(e.message))}>Refresh List</button>
    </div>
    <div className="ym-access-list">
      {devices.filter(d=>!d.revoked_at).map(d=><div key={d.id} className="ym-access-device">
        <div><strong>{d.device_name} {d.id===deviceId?'(This browser)':''}</strong><small>Registered {new Date(d.created_at).toLocaleDateString()}</small></div>
        <button disabled={busy} onClick={()=>revoke(d.id)}>Revoke</button>
      </div>)}
      {!devices.some(d=>!d.revoked_at)&&<p>No devices registered.</p>}
    </div>
    {message&&<p role="status" className="ym-access-message">{message}</p>}
  </section>;
}
