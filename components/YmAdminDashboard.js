'use client';
import { Fragment, useEffect, useRef, useState } from 'react';
import styles from './YmAdminDashboard.module.css';
import Link from 'next/link';
import { accessLabel, formatMemberExpiry } from '../lib/ym-auth/membership-term.mjs';

export default function YmAdminDashboard() {
  const [email, setEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePlan, setInvitePlan] = useState('unlimited');
  const [membershipId, setMembershipId] = useState(null);
  const [memberName, setMemberName] = useState('');
  const [termMessage, setTermMessage] = useState('');
  const [clock, setClock] = useState(Date.now);
  const [devices, setDevices] = useState(2);
  const [streams, setStreams] = useState(2);
  const [members, setMembers] = useState([]);
  const [adminUserId, setAdminUserId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedMember, setSelectedMember] = useState(null);
  const [memberDevices, setMemberDevices] = useState([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState('');
  const deviceRequest = useRef(null);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch('/api/ym-admin/members', { cache: 'no-store' });
      const j = await r.json();
      if (r.ok) { setMembers((j.members || []).map(m=>({...m,savedStatus:m.status}))); setAdminUserId(j.admin_user_id || null); }
      else setMessage(j.error || 'Could not load users');
    } catch {
      setMessage('Network error loading users');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); return () => deviceRequest.current?.abort(); }, []);
  useEffect(() => { const t=setInterval(()=>setClock(Date.now()),15000); return ()=>clearInterval(t); }, []);

  async function invite(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setInviteMessage('');
    try {
      const r = await fetch('/api/ym-admin/invite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, member_name:inviteName, access_plan:invitePlan, max_devices: devices, max_streams: streams }),
      });
      const j = await r.json();
      setInviteMessage(r.ok ? `Invitation sent to ${email}. Check Spam if necessary.` : j.error || 'Invitation failed');
      if (r.ok) { setEmail(''); setInviteName(''); setInvitePlan('unlimited'); await load(); }
    } catch { setInviteMessage('Network error sending invitation'); }
    finally { setBusy(false); }
  }

  async function update(m) {
    setBusy(true); setMessage('');
    try {
      const r = await fetch('/api/ym-admin/members', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: m.user_id, max_devices: Number(m.max_devices),
          max_streams: Number(m.max_streams), status: m.status,
        }),
      });
      const j = await r.json();
      const extra = Number(j.released_devices || 0);
      setMessage(r.ok ? `${m.role === 'admin' ? 'Administrator limits updated.' : 'Account updated.'}${extra ? ` ${extra} extra browser${extra === 1 ? '' : 's'} signed out automatically.` : ''}`
        : 'Update failed: ' + (j.error || 'Unknown error'));
      if (r.ok) {
        await load();
        if (selectedMember?.user_id === m.user_id) await fetchMemberDevices(m);
      }
    } catch { setMessage('Network error updating account'); }
    finally { setBusy(false); }
  }

  function closeDevices() {
    deviceRequest.current?.abort();
    setSelectedMember(null); setMemberDevices([]); setDevicesLoading(false); setDevicesError('');
  }

  async function fetchMemberDevices(member) {
    deviceRequest.current?.abort();
    const controller = new AbortController();
    deviceRequest.current = controller;
    setDevicesLoading(true); setDevicesError('');
    try {
      const r = await fetch(`/api/ym-admin/devices?user_id=${encodeURIComponent(member.user_id)}`, {
        cache: 'no-store', signal: controller.signal,
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || 'Unable to load devices');
      if (!controller.signal.aborted) setMemberDevices(j.devices || []);
    } catch (e) {
      if (!controller.signal.aborted) setDevicesError(e.message);
    } finally {
      if (!controller.signal.aborted) setDevicesLoading(false);
    }
  }

  function viewDevices(m) {
    if (busy) return;
    if (selectedMember?.user_id === m.user_id) { closeDevices(); return; }
    setMembershipId(null); setTermMessage('');
    setSelectedMember(m); setMemberDevices([]); setMessage('');
    fetchMemberDevices(m);
  }

  function viewMembership(m) {
    if (busy) return;
    if (membershipId===m.user_id) { setMembershipId(null); setTermMessage(''); return; }
    closeDevices(); setMembershipId(m.user_id); setMemberName(m.admin_display_name || ''); setTermMessage('');
  }
  async function saveMemberName(m) {
    if (busy) return;
    setBusy(true); setTermMessage('');
    try {
      const r=await fetch('/api/ym-admin/membership',{method:'PATCH',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({user_id:m.user_id,name:memberName})});
      const j=await r.json();
      if (!r.ok||!j.ok) throw Error(j.error || 'Name could not be saved');
      setMembers(prev=>prev.map(a=>a.user_id===m.user_id?{...a,admin_display_name:j.name}:a));
      setMemberName(j.name||'');setTermMessage('Member name saved. Access and profiles are unchanged.');
    } catch(e){setTermMessage(e.message||'Unable to save name');}
    finally{setBusy(false);}
  }
  async function changeTerm(m,plan) {
    if (busy) return;
    const existingPaid=m.access_plan==='monthly' && m.expires_at && Date.parse(m.expires_at)>Date.now();
    const description=plan==='trial'?'Start a new 48-hour trial now (replaces the previous expiry)':
      plan==='monthly'?(existingPaid?'Extend the current paid membership by one calendar month':'Activate one calendar month starting now'):
      'Remove the expiration date and grant ongoing access';
    if (!window.confirm(`${description} for ${m.admin_display_name || m.email}? This will activate the account.`)) return;
    setBusy(true);setTermMessage('');
    try{
      const r=await fetch('/api/ym-admin/membership',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({user_id:m.user_id,plan,expected_plan:m.access_plan??null,expected_expiry:m.expires_at??null,expected_status:m.savedStatus})});
      const j=await r.json();
      if(!r.ok||!j.ok){if(r.status===409)await load();throw Error(j.error||'Membership update failed');}
      setMembers(prev=>prev.map(a=>a.user_id===m.user_id?{...a,access_plan:j.access_plan,expires_at:j.expires_at,status:j.status,savedStatus:j.status}:a));
      setClock(Date.now());setTermMessage(j.expires_at?`Access active until ${formatMemberExpiry(j.expires_at)} (Panama time).`:'Access active with no expiration.');
    }catch(e){setTermMessage(e.message||'Unable to update membership');}
    finally{setBusy(false);}
  }

  async function deleteMember(m) {
    if (busy || m.role !== 'member' || m.user_id === adminUserId) return;
    const confirmation = window.prompt(`Permanently delete ${m.email}? This removes their login, viewer profiles, device records and stream sessions. This cannot be undone. To confirm, type DELETE.`);
    if (confirmation !== 'DELETE') return;
    setBusy(true); setMessage('');
    try {
      const r = await fetch('/api/ym-admin/members', {
        method:'DELETE', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({user_id:m.user_id,confirm:confirmation}),
      });
      const j = await r.json().catch(()=>({}));
      if (!r.ok || !j.ok) {
        if (j.auth_deleted) {
          if (selectedMember?.user_id === m.user_id) closeDevices();
          await load();
        }
        setMessage(j.error || 'Account deletion failed. Refresh before retrying.');
        return;
      }
      if (selectedMember?.user_id === m.user_id) closeDevices();
      if(membershipId===m.user_id){setMembershipId(null);setTermMessage('');}
      setMembers(prev=>prev.filter(member=>member.user_id!==m.user_id));
      setMessage(`Account deleted: ${m.email}. A new invitation is required to return.`);
    } catch { setMessage('Network error deleting account. Refresh before retrying.'); }
    finally { setBusy(false); }
  }

  async function changeMemberDevice(device, action) {
    if (!selectedMember || busy) return;
    const restoration = action === 'restore';
    const release = action === 'release';
    const prompt = restoration
      ? 'Unblock this device? It may sign in again when an active device slot is free.'
      : release ? 'Sign out this browser and free its slot? It can sign in again later.'
      : 'Block this device? It will lose access and any active stream sessions will end.';
    if (!confirm(prompt)) return;

    setBusy(true); setMessage('');
    try {
      const r = await fetch('/api/ym-admin/devices', {
        method: restoration ? 'POST' : release ? 'PATCH' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: selectedMember.user_id,
          device_id: device.id,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw Error(j.error || (restoration ? 'Restore failed' : 'Revoke failed'));
      await fetchMemberDevices(selectedMember);
      setMessage(restoration
        ? 'Device unblocked. The member can sign in when a slot is free.'
        : release ? 'Device signed out. Its slot is available again.' : 'Device blocked by admin. Its active slot has been freed.');
    } catch (e) {
      setMessage(e.message || 'Device update failed');
    } finally {
      setBusy(false);
    }
  }

  function edit(id, field, value) {
    setMembers(prev => prev.map(m => {
      if (m.user_id !== id) return m;
      if (field === 'max_devices') {
        const deviceCount = Number(value);
        const nextStreams = Number(m.max_streams) > deviceCount ? deviceCount : m.max_streams;
        return {...m, max_devices:value, max_streams:nextStreams};
      }
      return {...m, [field]:value};
    }));
  }

  const activeDevices = memberDevices.filter(d => !d.revoked_at && !d.released_at);
  const signedOutDevices = memberDevices.filter(d => !d.revoked_at && !!d.released_at);
  const revokedDevices = memberDevices.filter(d => !!d.revoked_at);
  const displayedMember = members.find(m => m.user_id === selectedMember?.user_id) || selectedMember;

  return <main className="ym-admin-wrap">
    <div className="ym-admin-head">
      <div><div className="ym-auth-kicker">ADMINISTRATOR ONLY</div>
        <h1>YMCINEMA Control Center</h1>
        <p>Manage private invitations and account allowances.</p>
      </div>
      <Link href="/account" className="ym-admin-link">My Account</Link>
    </div>
    <section className="ym-admin-card">
      <h2>Send a private invitation</h2>
      <p>Only you can invite new members. No signup or pricing appears publicly.</p>
      <form onSubmit={invite} className={`ym-admin-invite ${styles.inviteForm}`}>
        <label>Member name (optional)<input value={inviteName} onChange={e=>setInviteName(e.target.value)} maxLength={80} placeholder="Full name" /></label>
        <label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="member@example.com" /></label>
        <label>Devices<input type="number" min="1" max="20" value={devices} onChange={e => {
          const n = +e.target.value;
          setDevices(n); setStreams(s => Math.min(s, n));
        }} /></label>
        <label>Simultaneous streams<input type="number" min="1" max={Math.max(1, devices)} value={streams} onChange={e => setStreams(+e.target.value)} /></label>
        <label>Access term<select value={invitePlan} onChange={e=>setInvitePlan(e.target.value)}>
          <option value="unlimited">No expiry</option><option value="trial">Free trial · 2 days</option><option value="monthly">Paid · 1 month</option>
        </select></label>
        <button className="ym-auth-primary" disabled={busy}>Send invitation</button>
      </form>
      {inviteMessage && <p role="status" className="ym-auth-note">{inviteMessage}</p>}
    </section>
    <section className="ym-admin-card">
      <div className="ym-admin-head">
        <div><h2>Accounts</h2><p>Manage member names, trials, renewals, devices and account access.</p></div>
        <button onClick={load} className="ym-admin-link" disabled={loading || busy}>Refresh</button>
      </div>
      {message && <p role="status" className="ym-auth-note">{message}</p>}
      {loading ? <p>Loading accounts…</p> : <div className="ym-admin-table-wrap">
        <table className="ym-admin-table">
          <thead><tr><th>Member</th><th>Role</th><th>Devices</th><th>Streams</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{members.map(m => <Fragment key={m.user_id}><tr>
            <td className={styles.memberCell}>{m.admin_display_name && <strong className={styles.memberName}>{m.admin_display_name}</strong>}
              <span className={m.admin_display_name?styles.memberEmail:undefined}>{m.email}{m.role === 'admin' && m.user_id === adminUserId ? ' (You)' : ''}</span>
              {m.role==='member'&&!m.admin_display_name&&<button type="button" className={styles.nameLink} disabled={busy} onClick={()=>viewMembership(m)}>+ Add name</button>}
            </td><td>{m.role}</td>
            <td>{m.role === 'admin' ? 'Unlimited' : <input aria-label={`Device limit for ${m.email}`} type="number" min="1" max="20" value={m.max_devices} onChange={e => edit(m.user_id, 'max_devices', e.target.value)} />}</td>
            <td>{m.role === 'admin' ? 'Unlimited' : <input aria-label={`Stream limit for ${m.email}`} type="number" min="1" max="20" value={m.max_streams} onChange={e => edit(m.user_id, 'max_streams', e.target.value)} />}</td>
            <td>{m.role === 'admin' ? m.status : <select aria-label={`Account status for ${m.email}`} value={m.status} onChange={e => edit(m.user_id, 'status', e.target.value)}>
              <option value="active">Enabled</option><option value="suspended">Suspended</option>
            </select>}
              {m.role==='member'&&<div className={styles.termSummary}>
                <span className={styles.termBadge} data-tone={accessLabel({...m,status:m.savedStatus},clock).tone}>{accessLabel({...m,status:m.savedStatus},clock).state} · {accessLabel({...m,status:m.savedStatus},clock).plan}</span>
                {m.expires_at&&<small>{formatMemberExpiry(m.expires_at)}</small>}
              </div>}
            </td>
            <td>{m.role === 'admin' ? 'Unlimited access' : <>
              <div className={styles.actions}>
                <button disabled={busy} className="ym-admin-save" onClick={() => update(m)}>Save</button>
                <button disabled={busy} className="ym-admin-save" aria-expanded={selectedMember?.user_id === m.user_id}
                  aria-controls={selectedMember?.user_id === m.user_id ? `member-devices-${m.user_id}` : undefined}
                  onClick={() => viewDevices(m)}>{selectedMember?.user_id === m.user_id ? 'Devices ↑' : 'Devices ↓'}</button>
                {m.role==='member'&&<button type="button" className={styles.termButton} disabled={busy}
                  aria-expanded={membershipId===m.user_id} aria-controls={membershipId===m.user_id?`member-term-${m.user_id}`:undefined}
                  onClick={()=>viewMembership(m)}>{membershipId===m.user_id?'Membership ↑':'Membership ↓'}</button>}
                {m.role === 'member' && m.user_id !== adminUserId && <button type="button" className={styles.deleteButton} disabled={busy}
                  onClick={() => deleteMember(m)} aria-label={`Delete account ${m.email}`}>Delete</button>}
              </div>
            </>}</td>
          </tr>
      {membershipId === m.user_id && <tr className={styles.detailRow} id={`member-term-${m.user_id}`}><td colSpan={6} className={styles.detailCell}>
        <div className={`ym-admin-member-devices ${styles.detailPanel} ${styles.membershipPanel}`}>
          <div className={styles.detailHeader}><h3>Membership — {m.admin_display_name || m.email}</h3><button type="button" className="ym-admin-link" disabled={busy} onClick={()=>{setMembershipId(null);setTermMessage('');}}>Close ↑</button></div>
          <div className={styles.membershipGrid}>
            <section className={styles.termCard}>
              <h4>Member details</h4><p>{m.email}</p>
              <label htmlFor={`member-name-${m.user_id}`}>Member name (admin only)</label>
              <input id={`member-name-${m.user_id}`} className={styles.nameInput} maxLength={80} value={memberName} disabled={busy} placeholder="Enter full name" onChange={e=>setMemberName(e.target.value)}/>
              <button type="button" className="ym-admin-save" disabled={busy} onClick={()=>saveMemberName(m)}>Save name</button>
            </section>
            <section className={styles.termCard}>
              <h4>Access plan</h4>
              <span className={styles.termBadge} data-tone={accessLabel({...m,status:m.savedStatus},clock).tone}>{accessLabel({...m,status:m.savedStatus},clock).state} · {accessLabel({...m,status:m.savedStatus},clock).plan}</span>
              <p>Expires: {formatMemberExpiry(m.expires_at)}{m.expires_at?' (Panama time)':''}</p>
              <div className={styles.actions}>
                <button type="button" className={styles.termButton} disabled={busy} onClick={()=>changeTerm(m,'trial')}>Start 2-day trial</button>
                <button type="button" className="ym-admin-save" disabled={busy} onClick={()=>changeTerm(m,'monthly')}>{m.access_plan==='monthly'&&m.expires_at&&Date.parse(m.expires_at)>clock?'Renew 1 month':'Activate 1 month'}</button>
                <button type="button" className={styles.termButton} disabled={busy} onClick={()=>changeTerm(m,'unlimited')}>No expiry</button>
              </div>
              <p className={styles.hint}>Trials and monthly access expire automatically. To stop access early, select Suspended and Save in the account row. Payments are recorded manually; no automatic charges.</p>
            </section>
          </div>
          {termMessage&&<p role="status" className="ym-auth-note">{termMessage}</p>}
        </div></td></tr>}
      {selectedMember?.user_id === m.user_id && <tr className={styles.detailRow} id={`member-devices-${m.user_id}`}><td colSpan={6} className={styles.detailCell}><div className={`ym-admin-member-devices ${styles.detailPanel}`}>
        <div className={styles.detailHeader}><h3>Devices — {selectedMember.email}</h3><button type="button" className="ym-admin-link" onClick={closeDevices} disabled={busy}>Close ↑</button></div>
        <p>{activeDevices.length} of {displayedMember?.max_devices ?? '?'} signed-in device slots in use. Previously used browsers remain in history.</p>
        <button type="button" className="ym-admin-link" disabled={devicesLoading || busy}
          onClick={() => fetchMemberDevices(selectedMember)}>Refresh Devices</button>
        {devicesLoading ? <p role="status">Loading devices…</p> : devicesError ? <p role="alert" className="ym-auth-note">{devicesError}</p> : <>
          <h4>Currently signed-in devices (occupying slots)</h4>
          {activeDevices.length === 0 ? <p>No active devices.</p> : activeDevices.map(d =>
            <div className="ym-access-device" key={d.id}>
              <span><strong>{d.device_name}</strong><small>Last verified: {new Date(d.last_seen_at).toLocaleString()}</small></span>
              <span><button disabled={busy} onClick={() => changeMemberDevice(d, 'release')} className="ym-admin-save">Sign out</button>{' '}
              <button disabled={busy} onClick={() => changeMemberDevice(d, 'revoke')} className="ym-admin-save">Block</button></span>
            </div>
          )}
          <h4>Signed-out devices (slots available)</h4>
          {signedOutDevices.length === 0 ? <p>No signed-out devices.</p> : signedOutDevices.map(d =>
            <div className="ym-access-device" key={d.id}>
              <span><strong>{d.device_name}</strong><small>Signed out: {new Date(d.released_at).toLocaleString()}</small></span>
              <button disabled={busy} onClick={() => changeMemberDevice(d, 'revoke')} className="ym-admin-save">Block</button>
            </div>
          )}
          <h4>Blocked by administrator (history)</h4>
          {revokedDevices.length === 0 ? <p>No previously revoked devices.</p> : revokedDevices.map(d =>
            <div className="ym-access-device" key={d.id}>
              <span><strong>{d.device_name}</strong><small>Revoked: {new Date(d.revoked_at).toLocaleString()}</small></span>
              <button disabled={busy} onClick={() => changeMemberDevice(d, 'restore')} className="ym-admin-save">Unblock</button>
            </div>
          )}
          <p>Normal Sign Out automatically frees a slot. Block is a separate administrator action. Previously blocked devices require Unblock; signed-out devices can sign in again without admin approval if a slot is available.</p>
        </>}
        {message && <p role="status" className="ym-auth-note">{message}</p>}
      </div></td></tr>}
          </Fragment>)}</tbody>
        </table>
      </div>}

    </section>
    <p className="ym-auth-caption">Member device and stream limits are enforced automatically. Administrators have unlimited access. Signing out frees a slot while preserving device history. Admin-blocked devices require your approval to return.</p>
  </main>;
}
