import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getYmIdentity } from '../../../lib/ym-auth/admin';
import { profileFields, validProfileId, PROFILE_LIMIT } from '../../../lib/ym-auth/viewer-profiles.mjs';

export const dynamic = 'force-dynamic';
const reply = (data, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
const fields = 'id,name,avatar,created_at';
async function access(req) {
  const ctx = await getYmIdentity();
  if (!ctx.user || ctx.membership?.status !== 'active' ||
      (ctx.membership.expires_at && Date.parse(ctx.membership.expires_at) <= Date.now())) return null;
  const token = req.cookies.get('ymcinema_device')?.value || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const { data, error } = await ctx.admin.from('ymcinema_devices').select('id')
    .eq('user_id', ctx.user.id).eq('device_token_hash', createHash('sha256').update(token).digest('hex'))
    .is('revoked_at', null).is('released_at', null).maybeSingle();
  if (error) throw error;
  return data ? ctx : null;
}
function sameOrigin(req) {
  return !req.headers.get('origin') || req.headers.get('origin') === new URL(req.url).origin;
}
export async function GET(req) {
  try {
    const ctx = await access(req);
    if (!ctx) return reply({ error: 'Sign in with an authorized device.' }, 403);
    const { data, error } = await ctx.admin.from('ymcinema_viewer_profiles').select(fields)
      .eq('user_id', ctx.user.id).order('created_at', { ascending: true }).order('id');
    if (error) throw error;
    return reply({ userId: ctx.user.id, profiles: data || [], profileLimit: PROFILE_LIMIT,
      screenLimit: ctx.membership.role === 'admin' ? null : ctx.membership.max_streams });
  } catch { return reply({ error: 'Profiles are temporarily unavailable.' }, 503); }
}
export async function POST(req) {
  if (!sameOrigin(req)) return reply({ error: 'Origin denied' }, 403);
  try {
    const ctx = await access(req);
    if (!ctx) return reply({ error: 'Sign in with an authorized device.' }, 403);
    const body = await req.json().catch(() => null), input = profileFields(body);
    if (!input) return reply({ error: 'Choose an avatar and a name of 1–30 characters.' }, 400);
    const { data, error } = await ctx.admin.rpc('ym_create_viewer_profile', {
      p_user: ctx.user.id, p_name: input.name, p_avatar: input.avatar,
    });
    if (error) throw error;
    return data?.ok ? reply({ profile: data.profile }, 201) : reply({ error: data?.error || 'Could not create profile.' }, 409);
  } catch { return reply({ error: 'Could not create profile. Please retry.' }, 503); }
}
export async function PATCH(req) {
  if (!sameOrigin(req)) return reply({ error: 'Origin denied' }, 403);
  try {
    const ctx = await access(req);
    if (!ctx) return reply({ error: 'Sign in with an authorized device.' }, 403);
    const body = await req.json().catch(() => null), input = profileFields(body);
    if (!validProfileId(body?.id) || !input) return reply({ error: 'Invalid profile details.' }, 400);
    const { data, error } = await ctx.admin.from('ymcinema_viewer_profiles').update(input)
      .eq('user_id', ctx.user.id).eq('id', body.id).select(fields).maybeSingle();
    if (error) throw error;
    return data ? reply({ profile: data }) : reply({ error: 'Profile not found.' }, 404);
  } catch { return reply({ error: 'Could not save profile. Please retry.' }, 503); }
}
export async function DELETE(req) {
  if (!sameOrigin(req)) return reply({ error: 'Origin denied' }, 403);
  try {
    const ctx = await access(req);
    if (!ctx) return reply({ error: 'Sign in with an authorized device.' }, 403);
    const body = await req.json().catch(() => null);
    if (!validProfileId(body?.id)) return reply({ error: 'Invalid profile.' }, 400);
    const { data, error } = await ctx.admin.from('ymcinema_viewer_profiles').delete()
      .eq('user_id', ctx.user.id).eq('id', body.id).select('id').maybeSingle();
    if (error) throw error;
    return data ? reply({ ok: true }) : reply({ error: 'Profile not found.' }, 404);
  } catch { return reply({ error: 'Could not delete profile. Please retry.' }, 503); }
}
