import { NextResponse } from 'next/server';
import { getYmAdmin } from '../../../../lib/ym-auth/admin';
import { ACCESS_PLANS, isMemberId, normalizeAdminName } from '../../../../lib/ym-auth/membership-term.mjs';
export const dynamic = 'force-dynamic';
const reply = (body,status=200) => NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0'}});
const sameOrigin = req => !req.headers.get('origin') || req.headers.get('origin') === new URL(req.url).origin;

export async function POST(req) {
  if (!sameOrigin(req)) return reply({error:'Origin denied'},403);
  try {
    const ctx = await getYmAdmin();
    if (!ctx) return reply({error:'Forbidden'},403);
    const b = await req.json().catch(()=>null);
    if (!isMemberId(b?.user_id) || !ACCESS_PLANS.includes(b?.plan) ||
        ![null,...ACCESS_PLANS].includes(b?.expected_plan) ||
        !(b?.expected_expiry === null || (typeof b?.expected_expiry === 'string' && Number.isFinite(Date.parse(b.expected_expiry)))) ||
        !['active','suspended'].includes(b?.expected_status)) return reply({error:'Invalid membership details'},400);
    if (b.user_id.toLowerCase() === ctx.user.id.toLowerCase()) return reply({error:'Administrator access is protected'},403);
    const {data,error} = await ctx.admin.rpc('ym_admin_set_membership_term',{
      p_user:b.user_id,p_plan:b.plan,p_expected_plan:b.expected_plan,
      p_expected_expires_at:b.expected_expiry,p_expected_status:b.expected_status,
    });
    if (error) throw error;
    return data?.ok ? reply(data) : reply({error:data?.error || 'Unable to update membership'},409);
  } catch { return reply({error:'Membership update failed. Verify the membership SQL was applied, then refresh.'},500); }
}

export async function PATCH(req) {
  if (!sameOrigin(req)) return reply({error:'Origin denied'},403);
  try {
    const ctx = await getYmAdmin();
    if (!ctx) return reply({error:'Forbidden'},403);
    const b = await req.json().catch(()=>null);
    if (!isMemberId(b?.user_id) || !b || !Object.hasOwn(b,'name')) return reply({error:'Member and name required'},400);
    const name = normalizeAdminName(b.name);
    if (name === undefined) return reply({error:'Enter a name of up to 80 characters'},400);
    const {data,error} = await ctx.admin.from('ymcinema_memberships')
      .update({admin_display_name:name}).eq('user_id',b.user_id).eq('role','member')
      .select('admin_display_name').maybeSingle();
    if (error) throw error;
    return data ? reply({ok:true,name:data.admin_display_name}) : reply({error:'Member not found or protected'},404);
  } catch { return reply({error:'Could not save name. Verify the membership SQL was applied.'},500); }
}
