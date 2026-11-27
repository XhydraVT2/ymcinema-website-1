import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getYmIdentity } from '../../../../lib/ym-auth/admin';

export const dynamic = 'force-dynamic';
const COOKIE = 'ymcinema_device';
const respond = (data, status=200) => NextResponse.json(data,{status,
  headers:{'Cache-Control':'private, no-store, max-age=0'}});
const valid = token => typeof token==='string' && /^[a-f0-9]{64}$/.test(token);
const hash = value => createHash('sha256').update(value).digest('hex');

// Releasing the slot MUST happen before the browser deletes its auth cookies.
// This endpoint releases only the device owned by the authenticated user.
export async function POST(req) {
  const origin=req.headers.get('origin');
  if (origin && origin!==new URL(req.url).origin) return respond({error:'Origin denied'},403);
  try {
    const ctx=await getYmIdentity();
    const token=req.cookies.get(COOKIE)?.value;
    if (ctx.user && ctx.admin && valid(token)) {
      const {data:device,error:lookupError}=await ctx.admin.from('ymcinema_devices')
        .select('id').eq('user_id',ctx.user.id)
        .eq('device_token_hash',hash(token)).maybeSingle();
      if (lookupError) throw lookupError;
      if (device?.id) {
        const {data,error}=await ctx.admin.rpc('ym_release_device',{
          p_user:ctx.user.id,p_device_id:device.id,
        });
        if (error) throw error;
        if (!data?.ok) return respond({error:data?.error||'Could not sign out this browser'},409);
      }
    }
    const reply=respond({ok:true});
    reply.cookies.set(COOKIE,'',{httpOnly:true,sameSite:'lax',
      secure:process.env.NODE_ENV==='production',path:'/',maxAge:0});
    return reply;
  } catch {
    return respond({error:'Could not free this device slot. Please retry Sign Out.'},500);
  }
}
