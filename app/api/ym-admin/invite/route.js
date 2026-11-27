import { NextResponse } from 'next/server';
import { getYmAdmin } from '../../../../lib/ym-auth/admin';
export const dynamic = 'force-dynamic';
const noStore={'Cache-Control':'no-store'};
export async function POST(request) {
  try {
    const ctx=await getYmAdmin();
    if(!ctx)return NextResponse.json({error:'Not authorized'},{status:403,headers:noStore});
    const {email,max_devices,max_streams}=await request.json();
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
    const {error:dbError}=await ctx.admin.from('ymcinema_memberships').upsert({
      user_id:invited.user.id,role:'member',status:'active',max_devices:devices,max_streams:streams,
    },{onConflict:'user_id'});
    if(dbError)return NextResponse.json({error:'Email invitation sent, but account limits could not be saved. Contact administrator.'},{status:500,headers:noStore});
    return NextResponse.json({ok:true,email:clean},{headers:noStore});
  }catch{return NextResponse.json({error:'Could not send invitation. Check SMTP and server configuration.'},{status:500,headers:noStore});}
}
