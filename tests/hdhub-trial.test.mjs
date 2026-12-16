import test from "node:test";
import assert from "node:assert/strict";
import {hdHubManifest,hdHubTrialEnabled,validMediaSelection,hdHubEndpoint,hdHubCandidate,resolveHdHubStreams} from "../lib/hdhub-trial.mjs";
import {smartCandidateOrder,createSmartRun,nextSmartIndex,episodeSelection,SMART_TOTAL_MS} from "../lib/hdhub-smart.mjs";
const manifest = "https://addon.example.com/config%2Ftoken/manifest.json";
test("HDHub is opt-in, requires a valid server configuration", () => {
  assert.equal(hdHubTrialEnabled({STREMIO_HDHUB_MANIFEST:manifest}),false);
  assert.equal(hdHubTrialEnabled({YM_HDHUB_TRIAL_ENABLED:"true",STREMIO_HDHUB_MANIFEST:manifest}),true);
  for (const url of ["http://addon.example.com/manifest.json","https://localhost/manifest.json","https://127.0.0.1/manifest.json","https://bad.example.com/","https://a:b@addon.example.com/manifest.json"]) assert.equal(hdHubManifest(url),null);
});
test("movie and episode identifiers, encoded config, and query preservation", () => {
  assert.ok(hdHubEndpoint(manifest+"?key=value","tt123:2:4","series").includes("/config%2Ftoken/stream/series/tt123%3A2%3A4.json?key=value"));
  assert.ok(hdHubEndpoint(manifest,"tmdb:456","movie").endsWith("/tmdb%3A456.json"));
  assert.throws(() => hdHubEndpoint(manifest,"tt123/../x","movie"));
  assert.equal(validMediaSelection({type:"tv",id:"456",season:"2",episode:"3"}),true);
  assert.equal(validMediaSelection({type:"tv",id:"456",season:"2",episode:"0"}),false);
  assert.equal(validMediaSelection({type:"movie",id:"a"}),false);
});
test("direct HTTPS sources only; explicit format beats hint", () => {
  const mkv = hdHubCandidate({url:"https://media.example.com/video.mkv?token=x",name:"1080p HLS"});
  assert.deepEqual(mkv,{url:"https://media.example.com/video.mkv?token=x",quality:"1080P",format:"MKV"});
  for (const stream of [{infoHash:"abc"},{url:"http://media.example.com/v.mp4"},{url:"https://192.168.0.3/v.mp4"},{url:"https://media.example.com/v.avi"},{url:"https://media.example.com/v.mp4",behaviorHints:{proxyHeaders:{request:{Referer:"x"}}}}]) assert.equal(hdHubCandidate(stream),null);
  assert.equal(hdHubCandidate({url:"https://media.example.com/video",format:"HLS",name:"2160p"}).format,"HLS");
});
test("parallel lookups deduplicate and don't return secret metadata",async () => {
  const seen=[];
  const result = await resolveHdHubStreams({manifest,ids:["tt1","tmdb:42"],mediaType:"movie",fetcher:async (url,opts)=>{
    seen.push({url,opts});return new Response(JSON.stringify({streams:[{url:"https://media.example.com/film.mp4",name:"1080p",title:"private data"},{infoHash:"abc"}]}));
  }});
  assert.equal(seen.length,2);assert.equal(seen[0].opts.redirect,"error");
  assert.deepEqual(result.streams,[{url:"https://media.example.com/film.mp4",format:"MP4",quality:"1080P",label:"Watch 01"}]);
  assert.equal(result.unavailable,false);
});
test("provider failure vs successful empty response",async () => {
  const input={manifest,ids:["tt1"],mediaType:"movie"};
  const failed=await resolveHdHubStreams({...input,fetcher:async()=>new Response("bad",{status:502})});
  const empty=await resolveHdHubStreams({...input,fetcher:async()=>new Response(JSON.stringify({streams:[]}))});
  assert.equal(failed.unavailable,true);assert.equal(empty.unavailable,false);assert.deepEqual(empty.streams,[]);
});
test("prefer browser-compatible formats, then quality; skip MKV on Apple",()=>{
  const choices=[{format:"MKV",quality:"4K"},{format:"MP4",quality:"1080P"},{format:"HLS",quality:"4K"},{format:"Stream",quality:"4K"}].map(x=>({...x,url:"https://media.example.com/x"}));
  assert.deepEqual(smartCandidateOrder(choices,false),[2,1,3,0]);
  assert.deepEqual(smartCandidateOrder(choices,true),[2,1,3]);
});
test("startup attempts bounded; ignore stale failures and never switch after playback",()=>{
  const r=createSmartRun([4,2,1,0],100);
  assert.equal(nextSmartIndex(r,4,101),null);
  r.pending=false;
  assert.equal(nextSmartIndex(r,4,101),2);
  assert.equal(nextSmartIndex(r,4,102),null);
  assert.equal(nextSmartIndex(r,2,103),1);
  assert.equal(nextSmartIndex(r,1,104),null);
  assert.equal(r.failed,true);
  const started=createSmartRun([0,1],100);started.pending=false;started.started=true;
  assert.equal(nextSmartIndex(started,0,101),null);
  const expired=createSmartRun([0,1],100);expired.pending=false;
  assert.equal(nextSmartIndex(expired,0,100+SMART_TOTAL_MS),null);
});
test("season/episode passed to fallback but invalid values use safe defaults",()=>{
  const seasons=[{number:0,count:2},{number:1,count:10},{number:2,count:5}];
  assert.deepEqual(episodeSelection(seasons,"2","4"),{season:2,episode:4});
  assert.deepEqual(episodeSelection(seasons,null,null),{season:1,episode:1});
  assert.deepEqual(episodeSelection(seasons,"0","2"),{season:0,episode:2});
  assert.deepEqual(episodeSelection(seasons,"9","99"),{season:1,episode:1});
});


test("Apple auto ranks first best candidate then diversifies startup attempts by provider",()=>{
  const options=[
    {provider:"A",format:"HLS",quality:"4K"},
    {provider:"A",format:"HLS",quality:"4K"},
    {provider:"B",format:"MP4",quality:"1080P"},
    {provider:"C",format:"HLS",quality:"720P"},
    {provider:"B",format:"MKV",quality:"4K"},
  ].map(x=>({...x,url:"https://media.example.com/film"}));
  assert.deepEqual(smartCandidateOrder(options,true,true),[0,2,3,1]);
  assert.deepEqual(smartCandidateOrder(options,true,false),[0,1,2,3]);
});

test("More Streams SmartPlay prefers HDHub resolution, then format; excludes Apple MKV",()=>{
  const choices=[
    {format:"MP4",quality:"1080P"},
    {format:"MKV",quality:"4K"},
    {format:"HLS",quality:"4K"},
    {format:"Stream",quality:"4K"},
    {format:"MP4",quality:"720P"}
  ].map((x,i)=>({...x,url:"https://media.example.com/"+i}));
  assert.deepEqual(smartCandidateOrder(choices,false,false,true),[2,3,1,0,4]);
  assert.deepEqual(smartCandidateOrder(choices,true,false,true),[2,3,0,4]);
  const run=createSmartRun(smartCandidateOrder(choices,true,false,true),100);
  run.pending=false;
  assert.equal(nextSmartIndex(run,2,101),3);
  assert.equal(nextSmartIndex(run,3,102),0);
  run.started=true;
  assert.equal(nextSmartIndex(run,0,103),null);
});
