'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

export default function YmAdminDashboard() {
  const [email, setEmail] = useState('');
  const [devices, setDevices] = useState(2);
  const [streams, setStreams] = useState(2);
  const [members, setMembers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedMember, setSelectedMember] = useState(null);
  const [memberDevices, setMemberDevices] = useState([]);
  const [devicesLoading, setDevicesLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch('/api/ym-admin/members', { cache: 'no-store' });
      const j = await r.json();
      if (r.ok) setMembers(j.members || []);
      else setMessage(j.error || 'Could not load users');
    } catch {
      setMessage('Network error loading users');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function invite(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      const r = await fetch('/api/ym-admin/invite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, max_devices: devices, max_streams: streams }),
      });
      const j = await r.json();
      setMessage(r.ok ? `Invitation sent to ${email}. Check Spam if necessary.` : j.error || 'Invitation failed');
      if (r.ok) { setEmail(''); await load(); }
    } catch { setMessage('Network error sending invitation'); }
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
      setMessage(r.ok ? 'Account updated.' : 'Update failed: ' + (j.error || 'Unknown error'));
      if (r.ok) await load();
    } catch { setMessage('Network error updating account'); }
    finally { setBusy(false); }
  }

  async function fetchMemberDevices(member) {
    setDevicesLoading(true);
    try {
      const r = await fetch(`/api/ym-admin/devices?user_id=${encodeURIComponent(member.user_id)}`, {
        cache: 'no-store',
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || 'Unable to load devices');
      setMemberDevices(j.devices || []);
    } catch (e) {
      setMessage(e.message);
    } finally {
      setDevicesLoading(false);
    }
  }

  function viewDevices(m) {
    if (selectedMember?.user_id === m.user_id) {
      setSelectedMember(null);
      setMemberDevices([]);
      return;
    }
    setSelectedMember(m);
    setMemberDevices([]);
    setMessage('');
    fetchMemberDevices(m);
  }

  async function changeMemberDevice(device, action) {
    if (!selectedMember || busy) return;
    const restoration = action === 'restore';
    const prompt = restoration
      ? 'Restore this previously revoked device? It will be allowed to sign in again, provided there is a free device slot.'
      : 'Revoke this device? It will lose access and its active stream sessions will end.';
    if (!confirm(prompt)) return;

    setBusy(true); setMessage('');
    try {
      const r = await fetch('/api/ym-admin/devices', {
        method: restoration ? 'POST' : 'DELETE',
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
        ? 'Device restored. The member can now sign in on that same browser.'
        : 'Device revoked. One device slot has been freed.');
    } catch (e) {
      setMessage(e.message || 'Device update failed');
    } finally {
      setBusy(false);
    }
  }

  function edit(id, field, value) {
    setMembers(prev => prev.map(m => m.user_id !== id ? m : { ...m, [field]: value }));
  }

  const activeDevices = memberDevices.filter(d => !d.revoked_at);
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
      <form onSubmit={invite} className="ym-admin-invite">
        <label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="member@example.com" /></label>
        <label>Devices<input type="number" min="1" max="20" value={devices} onChange={e => {
          const n = +e.target.value;
          setDevices(n); setStreams(s => Math.min(s, n));
        }} /></label>
        <label>Simultaneous streams<input type="number" min="1" max={Math.max(1, devices)} value={streams} onChange={e => setStreams(+e.target.value)} /></label>
        <button className="ym-auth-primary" disabled={busy}>Send invitation</button>
      </form>
      {message && <p role="status" className="ym-auth-note">{message}</p>}
    </section>
    <section className="ym-admin-card">
      <div className="ym-admin-head">
        <div><h2>Accounts</h2><p>Change device allowances or suspend access.</p></div>
        <button onClick={load} className="ym-admin-link" disabled={loading}>Refresh</button>
      </div>
      {loading ? <p>Loading accounts…</p> : <div className="ym-admin-table-wrap">
        <table className="ym-admin-table">
          <thead><tr><th>Member</th><th>Role</th><th>Devices</th><th>Streams</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{members.map(m => <tr key={m.user_id}>
            <td>{m.email}</td><td>{m.role}</td>
            <td>{m.role === 'admin' ? m.max_devices : <input aria-label="Device limit" type="number" min="1" max="20" value={m.max_devices} onChange={e => edit(m.user_id, 'max_devices', e.target.value)} />}</td>
            <td>{m.role === 'admin' ? m.max_streams : <input aria-label="Stream limit" type="number" min="1" max="20" value={m.max_streams} onChange={e => edit(m.user_id, 'max_streams', e.target.value)} />}</td>
            <td>{m.role === 'admin' ? m.status : <select aria-label="Account status" value={m.status} onChange={e => edit(m.user_id, 'status', e.target.value)}>
              <option value="active">Active</option><option value="suspended">Suspended</option>
            </select>}</td>
            <td>{m.role === 'admin' ? 'Protected' : <>
              <button disabled={busy} className="ym-admin-save" onClick={() => update(m)}>Save</button>{' '}
              <button disabled={busy} className="ym-admin-save" onClick={() => viewDevices(m)}>Devices</button>
            </>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {selectedMember && <div className="ym-admin-member-devices">
        <h3>Devices — {selectedMember.email}</h3>
        <p>{activeDevices.length} of {displayedMember?.max_devices ?? '?'} slots in use.</p>
        <button type="button" className="ym-admin-link" disabled={devicesLoading || busy}
          onClick={() => fetchMemberDevices(selectedMember)}>Refresh Devices</button>
        {devicesLoading ? <p>Loading devices…</p> : <>
          <h4>Active devices</h4>
          {activeDevices.length === 0 ? <p>No active devices.</p> : activeDevices.map(d =>
            <div className="ym-access-device" key={d.id}>
              <span><strong>{d.device_name}</strong><small>Last seen: {new Date(d.last_seen_at).toLocaleString()}</small></span>
              <button disabled={busy} onClick={() => changeMemberDevice(d, 'revoke')} className="ym-admin-save">Revoke</button>
            </div>
          )}
          <h4>Previously revoked devices</h4>
          {revokedDevices.length === 0 ? <p>No previously revoked devices.</p> : revokedDevices.map(d =>
            <div className="ym-access-device" key={d.id}>
              <span><strong>{d.device_name}</strong><small>Revoked: {new Date(d.revoked_at).toLocaleString()}</small></span>
              <button disabled={busy} onClick={() => changeMemberDevice(d, 'restore')} className="ym-admin-save">Restore</button>
            </div>
          )}
          <p>To move a one-device account: revoke the current browser, then restore the old browser. The restored browser must retain its original YMCINEMA website data.</p>
        </>}
        {message && <p role="status" className="ym-auth-note">{message}</p>}
      </div>}
    </section>
    <p className="ym-auth-caption">Registered browser limits are enforced. Manage device changes here before a member signs in on a previously revoked device.</p>
  </main>;
}
