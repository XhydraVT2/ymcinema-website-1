'use client';
import {useState} from 'react';
import Link from 'next/link';
export default function TvApproval({code:initial,email}) {
  const [code,setCode]=useState(initial),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[done,setDone]=useState(false);
  async function approve(e) {
    e.preventDefault(); if(busy||done)return;setBusy(true);setMessage('');
    try {
      const r=await fetch('/api/ym-auth/tv/approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),cache:'no-store'});
      const result=await r.json();
      if(!r.ok||!result.ok)throw new Error(result.error||'Activation failed');
      setDone(true);setMessage('Your TV is activated. You can close this page and return to your television.');
    } catch(e){setMessage(e.message||'Could not activate TV.');} finally{setBusy(false);}
  }
  return <main className="ym-auth-stage"><section className="ym-auth-panel ym-account-panel">
    <div className="ym-auth-brand"><b>YM</b>CINEMA</div><h1>Activate your TV</h1>
    <p>Signed in as {email}. Only approve a code currently displayed on your own television. Only the TV will use a new device slot. Approving from your phone or computer does not register that browser.</p>
    <form className="ym-auth-form" onSubmit={approve}><label htmlFor="tv-code">TV activation code</label>
      <input id="tv-code" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={20} required disabled={done} autoComplete="off"/>
      <button className="ym-auth-primary" disabled={busy||done}>{done?'TV activated':busy?'Activating…':'Approve this TV'}</button>
    </form><p className="ym-auth-note" role="status">{message}</p><Link href="/account" className="ym-auth-home">Manage my devices</Link>
  </section></main>;
}
