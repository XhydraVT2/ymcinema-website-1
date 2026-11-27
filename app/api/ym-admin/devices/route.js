import { NextResponse } from 'next/server';
import { getYmAdmin } from '../../../../lib/ym-auth/admin';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
const response=(body,status=200)=>NextResponse.json(body,{status,headers});
const isUid=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/i.test(s);
export async function GET(request){
  try{
    const ctx=await getYmAdmin();if(!ctx)return response({error:'Forbidden'},403);
    const uid=new URL(request.url).searchParams.get('user_id');
    if(!isUid(uid))return response({error:'Invalid member'},400);
    const {data,error}=await ctx.admin.from('ymcinema_devices')
      .select('id,device_name,created_at,last_seen_at,revoked_at')
      .eq('user_id',uid).order('created_at',{ascending:false});
    if(error)throw error;
    return response({devices:data||[]});
  }catch{return response({error:'Unable to load member devices'},500);}
}
export async function DELETE(request){
  if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)
    return response({error:'Origin denied'},403);
  try{
    const ctx=await getYmAdmin();if(!ctx)return response({error:'Forbidden'},403);
    const {user_id,device_id}=await request.json();
    if(!isUid(user_id)||!isUid(device_id))return response({error:'Invalid member or device'},400);
    if(user_id===ctx.user.id)return response({error:'Revoke your own devices through My Account'},403);
    const {data,error}=await ctx.admin.rpc('ym_revoke_device',{p_user:user_id,p_device_id:device_id});
    if(error)throw error;
    return response(data,data?.ok?200:404);
  }catch{return response({error:'Unable to revoke device'},500);}
}
