import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getYmIdentity } from '../../../../lib/ym-auth/admin';

export const dynamic = 'force-dynamic';
const headers={'Cache-Control':'no-store'};
const respond=(data,status=200)=>NextResponse.json(data,{status,headers});
const hash=s=>createHash('sha256').update(s).digest('hex');
const validToken=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
export async function POST(req) {
  if(req.headers.get('origin') && req.headers.get('origin')!==new URL(req.url).origin)
    return respond({error:'Origin denied'},403);
  try {
    const ctx=await getYmIdentity();
    const m=ctx.membership;
    if(!ctx.user || !m || m.status!=='active' || (m.expires_at&&Date.parse(m.expires_at)<=Date.now()))
      return respond({error:'Sign in with an active membership'},403);
    const body=await req.json();
    if(!validToken(body.session_token))return respond({error:'Invalid stream token'},400);
    const action=String(body.action||'');
    let fn,params;
    if(action==='start') {
      if(!/^[0-9a-f-]{36}$/i.test(String(body.device_id||'')))return respond({error:'Invalid device ID'},400);
      // Bind the requested viewing slot to this authenticated browser's
      // registered device. A supplied device ID alone never grants access.
      const cookieToken = req.cookies.get('ymcinema_device')?.value;
      if (!validToken(cookieToken)) return respond({error:'Device registration required'},403);
      const { data: device, error: deviceError } = await ctx.admin.from('ymcinema_devices')
        .select('id').eq('user_id',ctx.user.id).eq('device_token_hash',hash(cookieToken))
        .is('revoked_at',null).is('released_at',null).maybeSingle();
      if (deviceError) throw deviceError;
      if (!device || device.id !== body.device_id) return respond({error:'Device not authorized'},403);
      fn='ym_start_stream';params={p_user:ctx.user.id,p_device_id:body.device_id,p_hash:hash(body.session_token)};
    } else if(action==='heartbeat') {
      fn='ym_stream_heartbeat';params={p_user:ctx.user.id,p_hash:hash(body.session_token)};
    } else if(action==='stop') {
      fn='ym_stop_stream';params={p_user:ctx.user.id,p_hash:hash(body.session_token)};
    } else return respond({error:'Invalid action'},400);
    const {data,error}=await ctx.admin.rpc(fn,params);
    if(error) throw error;
    return respond(data,data?.ok?200:409);
  } catch {return respond({error:'Stream test unavailable; verify Phase 2 SQL was run'},500);}
}
