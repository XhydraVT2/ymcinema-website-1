import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { createYmAdminClient, getYmIdentity } from '../../../../lib/ym-auth/admin';
import { activeMembership, bearer, tokenHash } from '../../../../lib/ym-auth/tv-token.mjs';
import { UUID, normalizeSnapshot, createReply } from '../../../../lib/ym-auth/tv-sync-pilot.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const table = 'ymcinema_tv_sync_pilot';
const enabled = () => process.env.YM_PRIVATE_ACCESS_ENABLED === 'true' && process.env.YM_TV_ENABLED === 'true';
const reply = (value,status=200) => NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
const denied = () => reply({ok:false,error:'Profile access not authorized.'},403);
const unavailable = () => reply({ok:false,error:'TV sync pilot is unavailable. Check the pilot database setup.'},503);
async function rows(result) {
  const {data,error} = await result;
  if (error) throw error;
  return data;
}
async function webContext() {
  const ctx = await getYmIdentity();
  if (!ctx.user || !activeMembership(ctx.membership)) return null;
  return {admin:ctx.admin,userId:ctx.user.id};
}
async function tvContext(token) {
  const admin = createYmAdminClient();
  const hash = tokenHash(token);
  const pair = await rows(admin.from('ymcinema_tv_pairings').select('user_id,device_id,token_hash').eq('token_hash',hash).maybeSingle());
  if (!pair?.user_id || !pair.device_id) return null;
  const [membership,device] = await Promise.all([
    rows(admin.from('ymcinema_memberships').select('status,expires_at').eq('user_id',pair.user_id).maybeSingle()),
    rows(admin.from('ymcinema_devices').select('id').eq('id',pair.device_id).eq('user_id',pair.user_id)
      .eq('device_token_hash',hash).is('revoked_at',null).is('released_at',null).maybeSingle())
  ]);
  return device && activeMembership(membership) ? {admin,userId:pair.user_id} : null;
}
async function profileFor(ctx,id) {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return rows(ctx.admin.from('ymcinema_viewer_profiles').select('id,name').eq('user_id',ctx.userId).eq('id',id).maybeSingle());
}
async function readSnapshot(ctx,id) {
  return rows(ctx.admin.from(table).select('snapshot_id,payload,reply,updated_at').eq('profile_id',id).maybeSingle());
}

// Browser-only: show snapshots belonging to the authenticated member's profiles.
export async function GET() {
  if (!enabled()) return unavailable();
  try {
    const ctx = await webContext();
    if (!ctx) return denied();
    const profiles = await rows(ctx.admin.from('ymcinema_viewer_profiles').select('id,name').eq('user_id',ctx.userId).order('created_at'));
    const ids = (profiles || []).map(p=>p.id);
    const snapshots = ids.length ? await rows(ctx.admin.from(table)
      .select('profile_id,snapshot_id,payload,reply,updated_at').in('profile_id',ids)) : [];
    return reply({ok:true,profiles:profiles||[],snapshots:snapshots||[]});
  } catch { return unavailable(); }
}

export async function POST(req) {
  if (!enabled()) return unavailable();
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return denied();
  try {
    const length = Number(req.headers.get('content-length') || 0);
    if (length > 35000) return reply({ok:false,error:'Request too large'},413);
    const raw = await req.text();
    if (raw.length > 35000) return reply({ok:false,error:'Request too large'},413);
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ok:false,error:'Invalid request'},400);
    const auth = req.headers.get('authorization');
    const token = bearer(auth);
    if (auth && !token) return denied();
    // Never let an untrusted TV request fall back to browser cookie identity.
    if (!token && origin !== new URL(req.url).origin) return denied();
    const ctx = token ? await tvContext(token) : await webContext();
    if (!ctx) return denied();
    const profile = await profileFor(ctx,body.profileId);
    if (!profile) return denied();
    if (token && body.operation === 'publish') {
      const payload = normalizeSnapshot(body);
      if (!payload) return reply({ok:false,error:'Invalid snapshot'},400);
      const snapshotId = randomUUID();
      await rows(ctx.admin.from(table).upsert({profile_id:profile.id,snapshot_id:snapshotId,payload,reply:null,updated_at:new Date().toISOString()},{onConflict:'profile_id'}));
      return reply({ok:true,snapshotId,progressCount:payload.progress.length,watchlistCount:payload.watchlist.length});
    }
    if (token && body.operation === 'read') {
      const snapshot = await readSnapshot(ctx,profile.id);
      return reply({ok:true,reply:snapshot?.reply || null});
    }
    if (!token && body.operation === 'reply') {
      if (typeof body.snapshotId !== 'string' || !UUID.test(body.snapshotId)) return reply({ok:false,error:'Invalid snapshot'},400);
      const snapshot = await readSnapshot(ctx,profile.id);
      if (!snapshot || snapshot.snapshot_id !== body.snapshotId) return reply({ok:false,error:'Snapshot changed. Refresh and try again.'},409);
      const response = createReply(snapshot.payload,body.key);
      if (!response) return reply({ok:false,error:'Choose a resume item.'},400);
      const updated = await rows(ctx.admin.from(table).update({reply:response}).eq('profile_id',profile.id)
        .eq('snapshot_id',body.snapshotId).select('snapshot_id').maybeSingle());
      return updated ? reply({ok:true}) : reply({ok:false,error:'Snapshot changed. Refresh and try again.'},409);
    }
    if (!token && body.operation === 'clear') {
      await rows(ctx.admin.from(table).delete().eq('profile_id',profile.id));
      return reply({ok:true});
    }
    return reply({ok:false,error:'Unsupported test operation'},400);
  } catch { return unavailable(); }
}
