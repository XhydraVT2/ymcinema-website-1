import { NextResponse } from 'next/server';
import { getYmAdmin } from '../../../../lib/ym-auth/admin';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store, max-age=0' };
const response = (body, status = 200) => NextResponse.json(body, { status, headers });
const isUid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const sameOrigin = (request) => {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
};

export async function GET(request) {
  try {
    const ctx = await getYmAdmin();
    if (!ctx) return response({ error: 'Forbidden' }, 403);
    const uid = new URL(request.url).searchParams.get('user_id');
    if (!isUid(uid)) return response({ error: 'Invalid member' }, 400);
    const { data, error } = await ctx.admin.from('ymcinema_devices')
      .select('id,device_name,created_at,last_seen_at,revoked_at,released_at')
      .eq('user_id', uid).order('created_at', { ascending: false });
    if (error) throw error;
    return response({ devices: data || [] });
  } catch {
    return response({ error: 'Unable to load member devices' }, 500);
  }
}

async function changeDevice(request, action) {
  if (!sameOrigin(request)) return response({ error: 'Origin denied' }, 403);
  try {
    const ctx = await getYmAdmin();
    if (!ctx) return response({ error: 'Forbidden' }, 403);
    const { user_id, device_id } = await request.json();
    if (!isUid(user_id) || !isUid(device_id)) {
      return response({ error: 'Invalid member or device' }, 400);
    }
    if (user_id === ctx.user.id) {
      return response({ error: 'Manage your own devices through My Account' }, 403);
    }
    // Never allow editing another administrator's registered devices.
    const { data: member, error: memberError } = await ctx.admin.from('ymcinema_memberships')
      .select('role').eq('user_id', user_id).maybeSingle();
    if (memberError) throw memberError;
    if (!member || member.role === 'admin') {
      return response({ error: 'Administrator devices are protected' }, 403);
    }
    const functionName = action === 'restore' ? 'ym_restore_device' : action === 'release' ? 'ym_release_device' : 'ym_revoke_device';
    const { data, error } = await ctx.admin.rpc(functionName, {
      p_user: user_id, p_device_id: device_id,
    });
    if (error) {
      // Missing restoration function means the new SQL migration has not been run.
      if (action === 'restore' && /ym_restore_device|could not find the function/i.test(error.message || '')) {
        return response({ error: 'Run the YMCINEMA Device Restore SQL in Supabase first.' }, 503);
      }
      throw error;
    }
    return response(data, data?.ok ? 200 : 409);
  } catch {
    return response({ error: `Unable to ${action} device` }, 500);
  }
}

export async function DELETE(request) { return changeDevice(request, 'revoke'); }
export async function POST(request) { return changeDevice(request, 'restore'); }

export async function PATCH(request) { return changeDevice(request, 'release'); }
