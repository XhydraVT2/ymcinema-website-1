import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteYmMember } from '../lib/ym-auth/delete-member.mjs';

const actor='00000000-0000-4000-8000-000000000001';
const member='00000000-0000-4000-8000-000000000002';
const body={user_id:member,confirm:'DELETE'};
function fixture({role='member',authError=null,cleanupError=null,actorRole='admin',status='active'}={}) {
  const calls=[];
  const db={auth:{admin:{deleteUser:async(id,soft)=>{calls.push(['auth',id,soft]);return {error:authError};}}},from(table){
    return {select(){return {eq(key,id){calls.push(['lookup',table,key,id]);return {maybeSingle:async()=>({data:role?{role}:null,error:null})};}};},
      delete(){return {eq:async(key,id)=>{calls.push(['cleanup',table,key,id]);return {error:table===cleanupError?new Error('test failure'):null};}};}};
  }};
  return {calls,ctx:{user:{id:actor},membership:{role:actorRole,status},admin:db}};
}
test('deletion requires active admin, explicit confirmation and valid ID',async()=>{
  for(const bad of [{user_id:member},{user_id:'bad',confirm:'DELETE'},null]){
    const {ctx,calls}=fixture();assert.equal((await deleteYmMember(ctx,bad)).status,400);assert.equal(calls.length,0);
  }
  for(const opts of [{actorRole:'member'},{status:'suspended'}]){
    const {ctx,calls}=fixture(opts);assert.equal((await deleteYmMember(ctx,body)).status,403);assert.equal(calls.length,0);
  }
});
test('protects all administrator accounts and self',async()=>{
  const {ctx,calls}=fixture({role:'admin'});
  assert.equal((await deleteYmMember(ctx,body)).status,403);
  assert.equal((await deleteYmMember(ctx,{user_id:actor,confirm:'DELETE'})).status,403);
  assert.equal(calls.length,1);assert.equal(calls[0][0],'lookup');
});
test('deletes Auth first then cleans only target rows, membership last',async()=>{
  const {ctx,calls}=fixture();
  assert.equal((await deleteYmMember(ctx,body)).status,200);
  assert.deepEqual(calls,[
    ['lookup','ymcinema_memberships','user_id',member],
    ['auth',member,false],
    ...['ymcinema_stream_sessions','ymcinema_devices','ymcinema_viewer_profiles','ymcinema_memberships'].map(t=>['cleanup',t,'user_id',member])
  ]);
});
test('does not delete application rows if Auth deletion is blocked',async()=>{
  const {ctx,calls}=fixture({authError:{status:500,code:'unexpected_failure'}});
  assert.equal((await deleteYmMember(ctx,body)).status,409);
  assert.equal(calls.length,2);
});
test('retry can finish cleanup of an already removed Auth user',async()=>{
  const {ctx,calls}=fixture({authError:{status:404,code:'user_not_found'}});
  assert.equal((await deleteYmMember(ctx,body)).status,200);assert.equal(calls.length,6);
});
test('cleanup failure is reported without hiding remaining membership',async()=>{
  const {ctx,calls}=fixture({cleanupError:'ymcinema_devices'});
  const outcome=await deleteYmMember(ctx,body);
  assert.equal(outcome.status,500);assert.equal(outcome.body.auth_deleted,true);
  assert.ok(!calls.some(c=>c[0]==='cleanup'&&c[1]==='ymcinema_memberships'));
});
test('unknown members are not deleted',async()=>{
  const {ctx,calls}=fixture({role:null});
  assert.equal((await deleteYmMember(ctx,body)).status,404);assert.equal(calls.length,1);
});
