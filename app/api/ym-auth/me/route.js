import { NextResponse } from 'next/server';
import { getYmIdentity } from '../../../../lib/ym-auth/admin';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const { user, membership } = await getYmIdentity({strict:true});
    const payload = user ? { signedIn: true, email: user.email, id: user.id,
      role: membership?.role || null, status: membership?.status || 'unassigned',
      unlimited: membership?.role === 'admin',
      max_devices: membership?.max_devices ?? null, max_streams: membership?.max_streams ?? null,
      expires_at: membership?.expires_at || null } : { signedIn: false };
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ signedIn: false, error: 'Auth unavailable' }, {status:503,headers:{'Cache-Control':'no-store'}}); }
}
