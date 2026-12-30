import { NextResponse } from 'next/server';
import { getYmIdentity } from '../../../../lib/ym-auth/admin';
import { activeMembership,validToken,tokenHash } from '../../../../lib/ym-auth/tv-token.mjs';
import { UUID } from '../../../../lib/ym-auth/tv-sync-pilot.mjs';
import { bridgeBase,validateMedia,resolveBridge,playerReply } from '../../../../lib/ym-auth/tv-player-test.mjs';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=30;
const json=(value,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
const deny=()=>json({ok:false,error:'Profile or viewing session not authorized.'},403);
const table='ymcinema_tv_sync_pilot';
async function data(query) {
  const r=await query;
  if(r.error) throw new Error('Test data unavailable');
  return r.data;
}
async function authorize(req,body) {
  const ctx=await getYmIdentity();
  if(!ctx.user||!activeMembership(ctx.membership)) return null;
  const cookie=req.cookies.get('ymcinema_device')?.value;
  if(!validToken(cookie)||!validToken(body.sessionToken)) return null;
  const device=await data(ctx.admin.from('ymcinema_devices').select('id').eq('user_id',ctx.user.id)
    .eq('device_token_hash',tokenHash(cookie)).is('revoked_at',null).is('released_at',null).maybeSingle());
  if(!device) return null;
  const lease=await data(ctx.admin.from('ymcinema_stream_sessions').select('device_id').eq('user_id',ctx.user.id)
    .eq('device_id',device.id).eq('session_token_hash',tokenHash(body.sessionToken)).is('ended_at',null).maybeSingle());
  if(!lease) return null;
  const heartbeat=await ctx.admin.rpc('ym_stream_heartbeat',{p_user:ctx.user.id,p_hash:tokenHash(body.sessionToken)});
  if(heartbeat.error||!heartbeat.data?.ok) return null;
  const profile=await data(ctx.admin.from('ymcinema_viewer_profiles').select('id,name')
    .eq('user_id',ctx.user.id).eq('id',body.profileId).maybeSingle());
  if(!profile)return null;
  const snapshot=await data(ctx.admin.from(table).select('snapshot_id,payload').eq('profile_id',profile.id)
    .eq('snapshot_id',body.snapshotId).maybeSingle());
  const item=validateMedia(snapshot?.payload?.progress?.find?.(v=>v.key===body.key));
  return {ctx,profile,snapshot,item};
}
async function toImdb(item) {
  if(/^tt[0-9]{1,12}$/.test(item.id)) return item.id;
  if(!process.env.TMDB_TOKEN) return null;
  try {
    const r=await fetch('https://api.themoviedb.org/3/'+item.kind+'/'+item.id+'/external_ids',{
      headers:{Authorization:'Bearer '+process.env.TMDB_TOKEN,Accept:'application/json'},cache:'no-store',
      redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if(!r.ok) return null;
    const d=await r.json();
    return /^tt[0-9]{1,12}$/.test(d?.imdb_id||'')?d.imdb_id:null;
  }catch{return null;}
}
export async function POST(req) {
  if(process.env.YM_PRIVATE_ACCESS_ENABLED!=='true'||process.env.YM_TV_ENABLED!=='true')return deny();
  if(req.headers.get('origin')!==new URL(req.url).origin)return deny();
  try {
    const n=Number(req.headers.get('content-length')||0);
    if(n>8000)return json({ok:false,error:'Request too large'},413);
    const raw=await req.text();
    if(raw.length>8000)return json({ok:false,error:'Request too large'},413);
    const body=JSON.parse(raw);
    if(!body||typeof body!=='object'||Array.isArray(body)||
      typeof body.profileId!=='string'||!UUID.test(body.profileId)||
      typeof body.snapshotId!=='string'||!UUID.test(body.snapshotId)||
      typeof body.key!=='string'||body.key.length>80||
      !['resolve','progress'].includes(body.operation))return json({ok:false,error:'Invalid test request'},400);
    const auth=await authorize(req,body);
    if(!auth)return deny();
    if(!auth.item)return json({ok:false,error:'TV snapshot changed or expired. Return to TV sync test and refresh.'},409);
    if(body.operation==='progress'){
      const reply=playerReply(auth.item,body.positionMs,body.durationMs);
      if(!reply)return json({ok:false,error:'Position or duration does not match the TV version. No test reply saved.'},400);
      const updated=await data(auth.ctx.admin.from(table).update({reply}).eq('profile_id',auth.profile.id)
        .eq('snapshot_id',auth.snapshot.snapshot_id).select('snapshot_id').maybeSingle());
      return updated?json({ok:true,reply}):json({ok:false,error:'Snapshot changed. Refresh first.'},409);
    }
    const base=process.env.YM_TV_TEST_BRIDGE_BASE;
    if(!bridgeBase(base))return json({ok:false,error:'TV bridge not configured. Add YM_TV_TEST_BRIDGE_BASE to Vercel and redeploy.'},503);
    const imdb=await toImdb(auth.item);
    if(!imdb)return json({ok:false,error:'Could not map this TV title to an IMDb identifier.'},422);
    try {
      const r=await resolveBridge({base,item:auth.item,imdb});
      return json({ok:true,profile:auth.profile.name,item:auth.item,streams:r.streams,skipped:r.skipped});
    }catch{return json({ok:false,error:'TV source temporarily unavailable. Try again shortly.'},502);}
  }catch{return json({ok:false,error:'TV player test unavailable. Please retry.'},503);}
}
