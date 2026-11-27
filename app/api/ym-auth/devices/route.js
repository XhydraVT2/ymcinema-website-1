import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getYmIdentity } from '../../../../lib/ym-auth/admin';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };
const DEVICE_COOKIE = 'ymcinema_device';
const respond = (value, status = 200) => NextResponse.json(value, { status, headers });
const validToken = (token) => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const hash = (s) => createHash('sha256').update(s).digest('hex');
const sameOrigin = (req) => !req.headers.get('origin') || req.headers.get('origin') === new URL(req.url).origin;
async function access() {
  const ctx = await getYmIdentity();
  if (!ctx.user || !ctx.membership || ctx.membership.status !== 'active' ||
      (ctx.membership.expires_at && Date.parse(ctx.membership.expires_at) <= Date.now())) return null;
  return ctx;
}
export async function GET(req) {
  try {
    const ctx = await access();
    if (!ctx) return respond({ error: 'Sign in with an active membership' }, 403);
    const { data, error } = await ctx.admin.from('ymcinema_devices')
      .select('id,device_name,created_at,last_seen_at,revoked_at,released_at')
      .eq('user_id',ctx.user.id).order('created_at',{ascending:false});
    if(error) throw error;
    const token = req.cookies.get(DEVICE_COOKIE)?.value;
    let thisDeviceId = null;
    if (validToken(token)) {
      const { data: current, error: currentError } = await ctx.admin.from('ymcinema_devices')
        .select('id').eq('user_id',ctx.user.id).eq('device_token_hash',hash(token)).maybeSingle();
      if (currentError) throw currentError;
      thisDeviceId = current?.id || null;
    }
    const list = data || [];
    const activeCount = list.filter(d => !d.revoked_at && !d.released_at).length;
    return respond({ devices: list, active_count: activeCount,
      current_device_id: thisDeviceId, max_devices:ctx.membership.max_devices });
  } catch { return respond({ error:'Device list unavailable' }, 500); }
}
export async function POST(req) {
  if (!sameOrigin(req)) return respond({ error: 'Origin denied' }, 403);
  try {
    const ctx=await access();
    if(!ctx) return respond({ error:'Sign in with an active membership' },403);
    const body=await req.json();
    if(!validToken(body.token)) return respond({ error:'Invalid device token' },400);
    const name=typeof body.name === 'string' ? body.name.slice(0,80) : 'Web browser';
    const { data, error } = await ctx.admin.rpc('ym_register_device',{
      p_user:ctx.user.id,p_hash:hash(body.token),p_name:name,
      p_agent:(req.headers.get('user-agent') || '').slice(0,350)
    });
    if(error) throw error;
    const response = respond(data, data?.ok ? 200 : 409);
    if (data?.ok) response.cookies.set(DEVICE_COOKIE, body.token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 365,
    });
    return response;
  } catch {return respond({error:'Device registration unavailable; verify Phase 2 SQL was run'},500);}
}
export async function DELETE(req) {
  if (!sameOrigin(req)) return respond({error:'Origin denied'},403);
  try {
    const ctx=await access();
    if(!ctx) return respond({error:'Sign in with an active membership'},403);
    const body=await req.json();
    if(!/^[0-9a-f-]{36}$/i.test(String(body.device_id||''))) return respond({error:'Invalid device ID'},400);
    const {data,error}=await ctx.admin.rpc('ym_release_device',{p_user:ctx.user.id,p_device_id:body.device_id});
    if(error)throw error;
    const response = respond(data, data?.ok?200:400);
    // If the user signs out the browser currently making this request,
    // remove its device cookie; other device cookies cannot be edited remotely.
    const cookieToken = req.cookies.get(DEVICE_COOKIE)?.value;
    if (data?.ok && validToken(cookieToken)) {
      const { data: current } = await ctx.admin.from('ymcinema_devices').select('id')
        .eq('user_id',ctx.user.id).eq('device_token_hash',hash(cookieToken)).maybeSingle();
      if (current?.id === body.device_id) response.cookies.set(DEVICE_COOKIE, '', {
        httpOnly:true, secure:process.env.NODE_ENV==='production',
        sameSite:'lax', path:'/', maxAge:0,
      });
    }
    return response;
  } catch {return respond({error:'Unable to sign out device'},500);}
}
