import { NextResponse } from 'next/server';
import { createYmAdminClient, getYmIdentity } from '../../../../../lib/ym-auth/admin';
import { activeMembership, bearer, createCode, normalizeCode, tokenHash, validCode, validToken } from '../../../../../lib/ym-auth/tv-token.mjs';
import { profileFields, PROFILE_LIMIT } from '../../../../../lib/ym-auth/viewer-profiles.mjs';
import { manifestUrl, loadCatalog, loadStreams } from '../../../../../lib/live-tv.mjs';
import { organizeLiveTv } from '../../../../../lib/live-tv-sections.mjs';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const reply = (data,status=200) => NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
const deny = () => reply({error:'TV access is not authorized. Activate your TV again.'},403);
const enabled = () => process.env.YM_PRIVATE_ACCESS_ENABLED === 'true' && process.env.YM_TV_ENABLED === 'true';
async function rpc(admin,fn,args) {
  const {data,error}=await admin.rpc(fn,args); if(error) throw error; return data;
}
async function context(admin,token) {
  if (!token) return null;
  const {data:pair,error}=await admin.from('ymcinema_tv_pairings').select('user_id,device_id,token_hash').eq('token_hash',tokenHash(token)).maybeSingle();
  if(error) throw error;
  if(!pair?.user_id || !pair.device_id) return null;
  const [{data:membership,error:me},{data:device,error:de}]=await Promise.all([
    admin.from('ymcinema_memberships').select('role,status,max_streams,expires_at').eq('user_id',pair.user_id).maybeSingle(),
    admin.from('ymcinema_devices').select('id').eq('id',pair.device_id).eq('user_id',pair.user_id).eq('device_token_hash',pair.token_hash).is('revoked_at',null).is('released_at',null).maybeSingle()
  ]);
  if(me||de) throw me||de;
  return device?{...pair,membership}:null;
}
async function ownsStream(admin,ctx,hash) {
  const {data,error}=await admin.from('ymcinema_stream_sessions').select('device_id').eq('user_id',ctx.user_id).eq('device_id',ctx.device_id).eq('session_token_hash',hash).is('ended_at',null).maybeSingle();
  if(error) throw error; return !!data;
}
export async function POST(req,{params}) {
  if(!enabled()) return reply({error:'TV activation is not enabled yet.'},503);
  const {action}=await params;
  if(req.headers.get('origin') && req.headers.get('origin')!==new URL(req.url).origin) return reply({error:'Origin denied'},403);
  const body=await req.json().catch(()=>null);
  if(!body || typeof body!=='object' || Array.isArray(body)) return reply({error:'Invalid request'},400);
  try {
    if(action==='approve') {
      if(req.headers.get('origin')!==new URL(req.url).origin) return reply({error:'Origin denied'},403);
      const ctx=await getYmIdentity();
      if(!ctx.user || !activeMembership(ctx.membership)) return deny();
      const code=normalizeCode(body.code);
      if(!validCode(code)) return reply({error:'Invalid activation code'},400);
      const result=await rpc(ctx.admin,'ym_tv_approve',{p_code:code,p_user:ctx.user.id});
      return reply(result,result?.ok?200:409);
    }
    const admin=createYmAdminClient();
    const token=bearer(req.headers.get('authorization'));
    if(!token) return deny();
    if(action==='begin') {
      const code=createCode();
      const name=typeof body.name==='string'?body.name.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,80):'Android TV';
      const result=await rpc(admin,'ym_tv_begin',{p_hash:tokenHash(token),p_code:code,p_name:name});
      return result?.ok?reply({code,expiresIn:600,interval:5}):reply(result,429);
    }
    if(action==='poll') return reply(await rpc(admin,'ym_tv_poll',{p_hash:tokenHash(token)}));
    const ctx=await context(admin,token);
    if(!ctx) return deny();
    if(action!=='signout' && !activeMembership(ctx.membership)) return reply({error:'Membership inactive. Contact your administrator.'},423);
    if(action==='status') {
      const {data,error}=await admin.from('ymcinema_viewer_profiles').select('id,name,avatar,created_at').eq('user_id',ctx.user_id).order('created_at').order('id');
      if(error) throw error;
      return reply({ok:true,userId:ctx.user_id,profiles:data||[],profileLimit:PROFILE_LIMIT,screenLimit:ctx.membership.role==='admin'?null:ctx.membership.max_streams});
    }
    if(action==='profile') {
      const input=profileFields(body);
      if(!input) return reply({error:'Enter a name and choose an avatar'},400);
      const result=await rpc(admin,'ym_create_viewer_profile',{p_user:ctx.user_id,p_name:input.name,p_avatar:input.avatar});
      return reply(result,result?.ok?200:409);
    }
    if(action==='signout') {
      const result=await rpc(admin,'ym_release_device',{p_user:ctx.user_id,p_device_id:ctx.device_id});
      if(result?.ok) await admin.from('ymcinema_tv_pairings').delete().eq('token_hash',ctx.token_hash);
      return reply(result,result?.ok?200:409);
    }
    if(action==='catalog') {
      const manifest=manifestUrl(); if(!manifest) return reply({error:'Live TV unavailable'},503);
      const catalog=await loadCatalog(manifest);
      return reply(organizeLiveTv(catalog.groups));
    }
    if(['start','heartbeat','stop','live'].includes(action)) {
      if(!validToken(body.sessionToken)) return reply({error:'Invalid viewing request'},400);
      const hash=tokenHash(body.sessionToken);
      if(action==='start') {
        const profile=body.profileId;
        if(typeof profile!=='string'||!/^[0-9a-f-]{36}$/i.test(profile)) return reply({error:'Choose a viewer profile'},400);
        const {data,error}=await admin.from('ymcinema_viewer_profiles').select('id').eq('user_id',ctx.user_id).eq('id',profile).maybeSingle();
        if(error) throw error; if(!data) return deny();
        const result=await rpc(admin,'ym_start_stream',{p_user:ctx.user_id,p_device_id:ctx.device_id,p_hash:hash});
        return reply(result,result?.ok?200:409);
      }
      if(!await ownsStream(admin,ctx,hash)) return reply({error:'Viewing session expired'},409);
      if(action==='stop') {
        const result=await rpc(admin,'ym_stop_stream',{p_user:ctx.user_id,p_hash:hash});
        return reply(result,result?.ok?200:409);
      }
      const result=await rpc(admin,'ym_stream_heartbeat',{p_user:ctx.user_id,p_hash:hash});
      if(!result?.ok) return reply(result,409);
      if(action==='heartbeat') return reply(result);
      if(typeof body.id!=='string'||!body.id||body.id.length>1000||/[\u0000-\u001f\u007f]/.test(body.id)) return reply({error:'Invalid event'},400);
      const manifest=manifestUrl(); if(!manifest) return reply({error:'Live TV unavailable'},503);
      return reply({streams:await loadStreams(manifest,body.id)});
    }
    return reply({error:'Unknown TV action'},404);
  } catch { return reply({error:'TV service temporarily unavailable. Please retry.'},503); }
}
