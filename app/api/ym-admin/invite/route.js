import { NextResponse } from 'next/server';
import { getYmAdmin } from '../../../../lib/ym-auth/admin';
import { ACCESS_PLANS, normalizeAdminName, invitationExpiry } from '../../../../lib/ym-auth/membership-term.mjs';
export const dynamic = 'force-dynamic';
const noStore={'Cache-Control':'no-store'};
export async function POST(request) {
  try {
    const ctx=await getYmAdmin();
    if(!ctx)return NextResponse.json({error:'Not authorized'},{status:403,headers:noStore});
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({error:'Origin denied'},{status:403,headers:noStore});
    const {email,max_devices,max_streams,member_name,access_plan='unlimited'}=await request.json();
    const name = normalizeAdminName(member_name);
    if (name === undefined || !ACCESS_PLANS.includes(access_plan)) return NextResponse.json({error:'Invalid name or access plan'},{status:400,headers:noStore});
    const clean=String(email||'').trim().toLowerCase();
    const devices=Number(max_devices),streams=Number(max_streams);
    if(clean.length>254|| !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)||
      !Number.isInteger(devices)||devices<1||devices>20||
      !Number.isInteger(streams)||streams<1||streams>devices)
      return NextResponse.json({error:'Enter a valid email and device/stream limits'},{status:400,headers:noStore});
    // Stable first-party redirect; never trust user-supplied redirect hosts.
    const site='https://ymcinemavm.vercel.app';
    const {data:invited,error:inviteError}=await ctx.admin.auth.admin.inviteUserByEmail(clean,{redirectTo:`${site}/activate`});
    if(inviteError)return NextResponse.json({error:inviteError.message},{status:400,headers:noStore});
    if(!invited?.user?.id)throw new Error('No invited user returned');
    const {data:created,error:dbError}=await ctx.admin.from('ymcinema_memberships').upsert({
      user_id:invited.user.id,role:'member',status:'active',max_devices:devices,max_streams:streams,
      admin_display_name:name,access_plan,expires_at:invitationExpiry(access_plan),
    },{onConflict:'user_id',ignoreDuplicates:true}).select('user_id').maybeSingle();
    if(dbError)return NextResponse.json({error:'Email invitation sent, but account limits could not be saved. Contact administrator.'},{status:500,headers:noStore});
    if(!created) return NextResponse.json({error:'Invitation sent, but an existing membership was preserved. Set its name and access term from Accounts.'},{status:409,headers:noStore});
    return NextResponse.json({ok:true,email:clean},{headers:noStore});
  }catch{return NextResponse.json({error:'Could not send invitation. Check SMTP and server configuration.'},{status:500,headers:noStore});}
}
