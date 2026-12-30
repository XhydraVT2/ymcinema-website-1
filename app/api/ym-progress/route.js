import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getYmIdentity } from '../../../lib/ym-auth/admin';
import { validProfileId } from '../../../lib/ym-auth/viewer-profiles.mjs';
import { durationCompatible } from '../../../lib/ym-auth/tv-position-test.mjs';

export const dynamic = 'force-dynamic';
const reply = (data, status=200) => NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const keyPattern = /^(movie:[1-9]\d{0,9}|tv:[1-9]\d{0,9}:[1-9]\d{0,3}:[1-9]\d{0,3})$/;
async function access(req, profileId) {
  if (!validProfileId(profileId)) return null;
  const ctx = await getYmIdentity();
  if (!ctx.user || ctx.membership?.status !== 'active' ||
      (ctx.membership.expires_at && Date.parse(ctx.membership.expires_at)<=Date.now())) return null;
  const token = req.cookies.get('ymcinema_device')?.value || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const [device,profile] = await Promise.all([
    ctx.admin.from('ymcinema_devices').select('id').eq('user_id',ctx.user.id)
      .eq('device_token_hash',createHash('sha256').update(token).digest('hex'))
      .is('revoked_at',null).is('released_at',null).maybeSingle(),
    ctx.admin.from('ymcinema_viewer_profiles').select('id').eq('id',profileId).eq('user_id',ctx.user.id).maybeSingle()
  ]);
  if (device.error || profile.error) throw Error('Access temporarily unavailable');
  return device.data && profile.data ? ctx : null;
}
export async function GET(req) {
  try {
    const params = new URL(req.url).searchParams;
    const profileId=params.get('profileId'), key=params.get('key'), seriesId=params.get('seriesId');
    const ctx=await access(req,profileId);
    if (!ctx) return reply({error:'Profile denied'},403);
    let query=ctx.admin.from('ymcinema_tv_library').select('record_key,revision,deleted,payload,updated_at')
      .eq('profile_id',profileId).eq('record_type','progress');
    if (key) {
      if (!keyPattern.test(key)) return reply({error:'Invalid key'},400);
      const {data,error}=await query.eq('record_key',key).maybeSingle();
      if (error) throw error;
      return reply({record:data});
    }
    if (seriesId !== null) {
      if (!/^[1-9]\d{0,9}$/.test(seriesId)) return reply({error:'Invalid series'},400);
      query=query.like('record_key','tv:'+seriesId+':%');
    }
    const {data,error}=await query.eq('deleted',false).order('updated_at',{ascending:false}).limit(100);
    if (error) throw error;
    return reply({records:(data||[]).filter(r=>{
      const p=r.payload; return keyPattern.test(r.record_key) && p?.position>=30000 &&
        (!p.duration || (p.position<p.duration*.95 && p.duration-p.position>30000));
    }).slice(0,20)});
  } catch { return reply({error:'Resume unavailable'},503); }
}
const trim=(s,n)=>typeof s==='string'?s.slice(0,n):'';
const imagePath=s=>typeof s==='string' && /^\/[a-zA-Z0-9_.-]+$/.test(s)?s:'';
export async function POST(req) {
  if (req.headers.get('origin') && req.headers.get('origin')!==new URL(req.url).origin) return reply({error:'Origin denied'},403);
  try {
    const b=await req.json().catch(()=>null);
    if (!b || !keyPattern.test(b.key||'') || !validProfileId(b.mutationId) ||
        !Number.isSafeInteger(b.revision) || b.revision<0 ||
        !Number.isSafeInteger(b.position) || !Number.isSafeInteger(b.duration) ||
        b.position<0 || b.duration<=0 || b.duration>999999999999 || b.position>b.duration+1000)
      return reply({error:'Invalid progress'},400);
    const ctx=await access(req,b.profileId);
    if (!ctx) return reply({error:'Profile denied'},403);
    // Protect a shared TV position from a web source containing a different cut.
    // The existing versioned RPC still rejects any concurrent write.
    const existing=await ctx.admin.from('ymcinema_tv_library').select('revision,deleted,payload')
      .eq('profile_id',b.profileId).eq('record_type','progress').eq('record_key',b.key).maybeSingle();
    if(existing.error)throw existing.error;
    const previous=existing.data;
    if(previous&&!previous.deleted&&previous.payload?.media?.syncOrigin==='tv'&&
        previous.payload.duration>0&&!durationCompatible(previous.payload.duration,b.duration))
      return reply({error:'Different video length. TV resume position protected.'},409);
    const [kind,id,season,episode]=b.key.split(':');
    const m=b.media||{};
    const media={id:Number(id),kind,title:trim(m.title,250)||'Untitled',overview:trim(m.overview,850),
      posterPath:imagePath(m.posterPath),backdropPath:imagePath(m.backdropPath),
      year:trim(m.year,4),rating:Number.isFinite(m.rating)?Math.min(10,Math.max(0,m.rating)):0,
      imdbId:/^tt\d{1,15}$/.test(m.imdbId||'')?m.imdbId:'',
      episodeTitle:'',watchedAt:Date.now(),...(kind==='tv'?{season:Number(season),episode:Number(episode)}:{})};
    const deleted=b.position>=b.duration*.95 || b.duration-b.position<=30000;
    if (!deleted && b.position===0) return reply({error:'No progress'},400);
    const {data,error}=await ctx.admin.rpc('ym_web_library_progress',{
      p_user:ctx.user.id,p_profile_id:b.profileId,p_key:b.key,p_base_revision:b.revision,
      p_mutation_id:b.mutationId,p_payload:{media,position:Math.min(b.position,b.duration),duration:b.duration},p_deleted:deleted
    });
    if (error) throw error;
    if (!data?.ok) return reply({error:data?.error||'Progress changed on another device',conflict:!!data?.conflict},409);
    return reply({revision:data.revision,deleted});
  } catch { return reply({error:'Could not save progress'},503); }
}

// Use the existing versioned progress RPC to write a tombstone.
// This clears one movie/episode for the authenticated viewer profile only.
export async function DELETE(req) {
  if (req.headers.get('origin') && req.headers.get('origin')!==new URL(req.url).origin)
    return reply({error:'Origin denied'},403);
  try {
    const b=await req.json().catch(()=>null);
    if (!b || !keyPattern.test(b.key||'') || !validProfileId(b.mutationId) ||
        !Number.isSafeInteger(b.revision) || b.revision<1)
      return reply({error:'Invalid removal'},400);
    const ctx=await access(req,b.profileId);
    if (!ctx) return reply({error:'Profile denied'},403);
    const {data,error}=await ctx.admin.rpc('ym_web_library_progress',{
      p_user:ctx.user.id,p_profile_id:b.profileId,p_key:b.key,p_base_revision:b.revision,
      p_mutation_id:b.mutationId,p_payload:{},p_deleted:true
    });
    if (error) throw error;
    if (!data?.ok) return reply({error:'Progress changed on another device. Refresh and try again.',conflict:!!data?.conflict},409);
    return reply({revision:data.revision,deleted:true});
  } catch { return reply({error:'Could not remove progress'},503); }
}
