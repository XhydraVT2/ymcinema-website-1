import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getYmIdentity } from '../../../../lib/ym-auth/admin';

export const dynamic = 'force-dynamic';
const COOKIE = 'ymcinema_device';
const respond = (data, status = 200) => NextResponse.json(data, {
  status,
  headers: { 'Cache-Control': 'private, no-store, max-age=0' },
});
const valid = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const hash = value => createHash('sha256').update(value).digest('hex');

export async function POST(req) {
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) {
    return respond({ error: 'Origin denied' }, 403);
  }

  try {
    const ctx = await getYmIdentity();
    if (!ctx.user || !ctx.admin) {
      return respond({ error: 'Sign in again before signing out this device.' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    // Prefer the cookie, but use the same browser's authenticated local token
    // as a fallback when a browser does not send the cookie.
    const candidates = [req.cookies.get(COOKIE)?.value, body?.token].filter(valid);
    const uniqueCandidates = [...new Set(candidates)];
    if (!uniqueCandidates.length) {
      return respond({ error: 'This browser could not be identified. Refresh and try Sign Out again.' }, 409);
    }

    let device = null;
    for (const candidate of uniqueCandidates) {
      const { data, error } = await ctx.admin
        .from('ymcinema_devices')
        .select('id,revoked_at,released_at')
        .eq('user_id', ctx.user.id)
        .eq('device_token_hash', hash(candidate))
        .maybeSingle();
      if (error) throw error;
      if (data) { device = data; break; }
    }
    if (!device) {
      return respond({ error: 'This browser registration was not found. Refresh My Devices and try again.' }, 409);
    }

    if (!device.revoked_at && !device.released_at) {
      const { data, error } = await ctx.admin.rpc('ym_release_device', {
        p_user: ctx.user.id,
        p_device_id: device.id,
      });
      if (error) throw error;
      if (!data?.ok) {
        return respond({ error: data?.error || 'Could not free this device slot.' }, 409);
      }
    }

    const reply = respond({ ok: true, released: !device.released_at && !device.revoked_at });
    reply.cookies.set(COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    });
    return reply;
  } catch (error) {
    console.error('[YMCINEMA] Device sign-out release failed:', error);
    return respond({ error: 'Could not free this device slot. Please retry Sign Out.' }, 500);
  }
}
