import { NextResponse } from 'next/server';
import { getYmAdmin } from '../../../../lib/ym-auth/admin';
export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control':'no-store' };
export async function GET() {
  try {
    const ctx = await getYmAdmin();
    if (!ctx) return NextResponse.json({ error:'Forbidden' },{status:403,headers:noStore});
    const {data, error}=await ctx.admin.from('ymcinema_memberships')
      .select('user_id,role,status,max_devices,max_streams,expires_at,created_at').order('created_at',{ascending:false});
    if (error) throw error;
    // Don't expose passwords or auth provider details; only needed emails.
    const {data:users, error:listError}=await ctx.admin.auth.admin.listUsers({page:1,perPage:200});
    if(listError) throw listError;
    const emails=new Map((users?.users||[]).map(u=>[u.id,u.email]));
    return NextResponse.json({
      admin_user_id: ctx.user.id,
      members: (data || []).map(m => ({ ...m, email: emails.get(m.user_id) || 'Unknown' })),
    }, { headers: noStore });
  } catch(e) { return NextResponse.json({error:'Could not load memberships'},{status:500,headers:noStore}); }
}

export async function PATCH(request) {
  try {
    const ctx=await getYmAdmin();
    if(!ctx)return NextResponse.json({error:'Forbidden'},{status:403,headers:noStore});
    const body=await request.json();
    const uid=String(body.user_id||'');
    const devices=Number(body.max_devices),streams=Number(body.max_streams);
    if(!/^[0-9a-f-]{36}$/i.test(uid)||!Number.isInteger(devices)||!Number.isInteger(streams)||
      devices<1||devices>20||streams<1||streams>devices||!['active','suspended'].includes(body.status))
      return NextResponse.json({error:'Invalid limits or account'},{status:400,headers:noStore});
    const { data: target, error: targetError } = await ctx.admin
      .from('ymcinema_memberships')
      .select('role,status')
      .eq('user_id', uid)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!target) return NextResponse.json({ error: 'Account not found' }, { status: 404, headers: noStore });

    let data;
    let error;
    if (target.role === 'admin') {
      // An administrator may adjust only their own allowances. Other admin
      // accounts remain protected, and role/status cannot be changed here.
      if (uid !== ctx.user.id || body.status !== target.status) {
        return NextResponse.json({ error: 'Other administrator accounts are protected' },
          { status: 403, headers: noStore });
      }

      // Do not lower the device allowance below the number of currently
      // signed-in devices. This avoids silently leaving excess sessions active.
      const { count, error: countError } = await ctx.admin
        .from('ymcinema_devices')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', uid)
        .is('revoked_at', null)
        .is('released_at', null);
      if (countError) throw countError;
      if (devices < (count || 0)) {
        return NextResponse.json({
          error: `This account currently has ${count} signed-in device(s). Sign out extra devices before lowering the device limit.`,
        }, { status: 409, headers: noStore });
      }

      const { data: updated, error: updateError } = await ctx.admin
        .from('ymcinema_memberships')
        .update({ max_devices: devices, max_streams: streams })
        .eq('user_id', uid)
        .eq('role', 'admin')
        .select('user_id,max_devices,max_streams,status')
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updated) return NextResponse.json({ error: 'Could not update administrator limits' },
        { status: 409, headers: noStore });
      data = { ok: true, ...updated, released_devices: 0 };
    } else {
      // Atomic member update: the database function reconciles excess devices
      // and stream sessions when limits are reduced.
      const result = await ctx.admin.rpc('ym_admin_set_member_limits', {
        p_user: uid, p_devices: devices, p_streams: streams, p_status: body.status,
      });
      data = result.data;
      error = result.error;
    }
    if(error) throw error;
    if(!data?.ok) return NextResponse.json({error:data?.error||'Could not update member'},
      {status:409,headers:noStore});
    return NextResponse.json(data,{headers:noStore});
  } catch { return NextResponse.json({error:'Update failed'},{status:500,headers:noStore}); }
}
