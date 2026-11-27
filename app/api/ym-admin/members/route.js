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
    return NextResponse.json({members:(data||[]).map(m=>({...m,email:emails.get(m.user_id)||'Unknown'}))},{headers:noStore});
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
    const {data:target}=await ctx.admin.from('ymcinema_memberships').select('role').eq('user_id',uid).maybeSingle();
    if(!target||target.role==='admin')return NextResponse.json({error:'Admin accounts cannot be edited here'},{status:403,headers:noStore});
    // Atomic: saving a smaller limit automatically signs out surplus browsers,
    // retains their history, and ends their active streaming sessions.
    const {data, error}=await ctx.admin.rpc('ym_admin_set_member_limits',{
      p_user:uid, p_devices:devices, p_streams:streams, p_status:body.status,
    });
    if(error) throw error;
    if(!data?.ok) return NextResponse.json({error:data?.error||'Could not update member'},
      {status:409,headers:noStore});
    return NextResponse.json(data,{headers:noStore});
  } catch { return NextResponse.json({error:'Update failed'},{status:500,headers:noStore}); }
}
