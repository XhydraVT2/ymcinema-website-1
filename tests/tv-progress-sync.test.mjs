import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCandidate,cloudRecord,decide,mutation,compatible} from '../lib/ym-auth/tv-progress-sync.mjs';
const now=1760000000000;
const candidate=(over={})=>normalizeCandidate({key:'movie:42',position:3974000,duration:12146000,watchedAt:now-1000,knownRevision:0,dirty:true,media:{title:'Example',posterPath:'/poster.jpg'},...over},now);
const cloud=(over={})=>cloudRecord({record_key:'movie:42',revision:4,deleted:false,updated_at:new Date(now-60000).toISOString(),payload:{position:2340000,duration:12146000,media:{title:'Example'}},...over});
test('first sync publishes newer TV milliseconds into existing website library',()=>{
 const c=candidate(),r=cloud();assert.equal(decide(c,r),'push');
 const m=mutation(c,r,'push','mutation');assert.equal(m.p_base_revision,4);assert.equal(m.p_payload.position,3974000);
 assert.equal(m.p_payload.media.id,42);assert.equal(m.p_payload.media.syncOrigin,'tv');
});
test('newer website position pulled; revision conflict never overwrites',()=>{
 assert.equal(decide(candidate({watchedAt:now-120000}),cloud()),'pull');
 assert.equal(decide(candidate({knownRevision:3}),cloud()),'pull');
 assert.equal(decide(candidate({knownRevision:4}),cloud()),'push');
});
test('duration mismatch prevents exchange; same position avoids echo',()=>{
 assert.equal(decide(candidate({duration:7200000}),cloud()),'different');
 assert.equal(decide(candidate({position:2340000,imported:true}),cloud()),'same');
 assert.equal(compatible(12000000,9000000),false);
});
test('deletion requires observed revision; completed title becomes tombstone',()=>{
 assert.equal(decide(candidate({remove:true,knownRevision:4}),cloud()),'delete');
 assert.equal(decide(candidate({remove:true,knownRevision:3}),cloud()),'pull');
 assert.equal(decide(candidate({position:12110000,knownRevision:4}),cloud()),'delete');
 assert.equal(decide(candidate({position:12110000}),null),'skip');
});
test('imported item cannot echo; tombstone wins against stale replay',()=>{
 assert.equal(decide(candidate({imported:true}),cloud()),'pull');
 assert.equal(decide(candidate({imported:true}),null),'skip');
 assert.equal(decide(candidate({knownRevision:3}),cloud({deleted:true})),'pull');
});
test('invalid candidates rejected, episode key canonical, no stream URL or private fields',()=>{
 assert.equal(candidate({key:'movie:tt42'}),null);
 assert.equal(candidate({key:'tv:42:0:1'}),null);
 assert.equal(candidate({watchedAt:now+600000}),null);
 assert.equal(candidate({position:12150000}),null);
 const c=candidate({key:'tv:77:2:5',media:{title:'Series',id:999,imdbId:'tt123456',secret:'x',posterPath:'https://example.com/a.jpg',stream:'private'}});
 assert.deepEqual([c.media.id,c.media.season,c.media.episode],[77,2,5]);
 assert.equal(c.media.stream,undefined);assert.equal(c.media.secret,undefined);assert.equal(c.media.posterPath,'');
});

test('complete exchange: TV publishes, website advances, TV pulls, web removal stays removed',async()=>{
 const {exchange}=await import('../lib/ym-auth/tv-progress-sync.mjs');
 let row=cloud();let writes=0;
 const load=async()=>new Map(row?[[row.key,row]]:[]);
 const write=async args=>{
  writes++;
  if(args.p_base_revision!==(row?.revision||0))return {ok:false,conflict:true};
  row=cloud({revision:args.p_base_revision+1,deleted:args.p_deleted,payload:args.p_payload,updated_at:new Date(now).toISOString()});
  return {ok:true,revision:row.revision};
 };
 let result=await exchange([candidate()],load,write,()=> 'id');
 assert.equal(result.records[0].position,3974000);assert.equal(result.outcomes[0].revision,5);
 // An unchanged TV can pull a more recent browser save instead of re-uploading.
 row=cloud({revision:6,payload:{position:4250000,duration:12146000,media:{title:'Example'}}});
 result=await exchange([candidate({knownRevision:5,dirty:false})],load,write,()=> 'id');
 assert.equal(result.outcomes[0].state,'pull');assert.equal(result.records[0].position,4250000);
 row=cloud({revision:7,deleted:true});
 result=await exchange([candidate({knownRevision:6,position:4250000,dirty:false})],load,write,()=> 'id');
 assert.equal(result.outcomes[0].state,'pull');assert.equal(result.records[0].deleted,true);
 assert.equal(writes,1);
});

test('failed revision mutation does not acknowledge a stale TV save',async()=>{
 const {exchange}=await import('../lib/ym-auth/tv-progress-sync.mjs');
 let row=cloud();
 const result=await exchange([candidate({knownRevision:4})],async()=>new Map([[row.key,row]]),async()=>{
  row=cloud({revision:5,payload:{position:4400000,duration:12146000,media:{title:'Example'}}});
  return {ok:false,conflict:true};
 },()=> 'id');
 assert.equal(result.outcomes[0].state,'conflict');
 assert.equal(result.outcomes[0].revision,undefined);
 assert.equal(result.records[0].position,4400000);
});
