import {NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {createYmAdminClient} from '../../../../lib/ym-auth/admin';
import {activeMembership,bearer,tokenHash} from '../../../../lib/ym-auth/tv-token.mjs';
import {UUID,normalizeCandidate,cloudRecord,exchange} from '../../../../lib/ym-auth/tv-progress-sync.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=30;
const reply=(body,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
const denied=()=>reply({ok:false,error:'Profile not authorized'},403);
const table='ymcinema_tv_library';
async function rows(q){const {data,error}=await q;if(error)throw error;return data;}
async function authorize(token,profileId){
 const admin=createYmAdminClient(),hash=tokenHash(token);
 const pair=await rows(admin.from('ymcinema_tv_pairings').select('user_id,device_id').eq('token_hash',hash).maybeSingle());
 if(!pair?.user_id||!pair.device_id)return null;
 const [membership,device,profile]=await Promise.all([
  rows(admin.from('ymcinema_memberships').select('status,expires_at').eq('user_id',pair.user_id).maybeSingle()),
  rows(admin.from('ymcinema_devices').select('id').eq('id',pair.device_id).eq('user_id',pair.user_id)
   .eq('device_token_hash',hash).is('revoked_at',null).is('released_at',null).maybeSingle()),
  rows(admin.from('ymcinema_viewer_profiles').select('id').eq('id',profileId).eq('user_id',pair.user_id).maybeSingle())
 ]);
 return device&&profile&&activeMembership(membership)?{admin,userId:pair.user_id}:null;
}
async function load(ctx,profileId){
 const result=await rows(ctx.admin.from(table).select('record_key,revision,deleted,payload,updated_at')
  .eq('profile_id',profileId).eq('record_type','progress').order('updated_at',{ascending:false}).limit(1000));
 return new Map((result||[]).map(cloudRecord).filter(Boolean).map(r=>[r.key,r]));
}
export async function POST(req){
 if(process.env.YM_PRIVATE_ACCESS_ENABLED!=='true'||process.env.YM_TV_ENABLED!=='true')return denied();
 const token=bearer(req.headers.get('authorization'));
 if(!token)return denied();
 const origin=req.headers.get('origin');if(origin&&origin!==new URL(req.url).origin)return denied();
 try{
  if(Number(req.headers.get('content-length')||0)>160000)return reply({ok:false,error:'Request too large'},413);
  const raw=await req.text();if(raw.length>160000)return reply({ok:false,error:'Request too large'},413);
  let body;try{body=JSON.parse(raw);}catch{return reply({ok:false,error:'Invalid request'},400);}
  if(!body||typeof body.profileId!=='string'||!UUID.test(body.profileId)||!Array.isArray(body.items)||body.items.length>80)
    return reply({ok:false,error:'Invalid request'},400);
  const items=body.items.map(c=>normalizeCandidate(c));
  if(items.some(c=>!c)||new Set(items.map(c=>c.key)).size!==items.length)return reply({ok:false,error:'Invalid history entry'},400);
  const ctx=await authorize(token,body.profileId);if(!ctx)return denied();
  const result=await exchange(items,()=>load(ctx,body.profileId),async args=>{
   const {data,error}=await ctx.admin.rpc('ym_web_library_progress',{
    p_user:ctx.userId,p_profile_id:body.profileId,...args
   });
   if(error)throw error;
   return data;
  },randomUUID);
  return reply(result);
 }catch{return reply({ok:false,error:'Shared history temporarily unavailable'},503);}
}
