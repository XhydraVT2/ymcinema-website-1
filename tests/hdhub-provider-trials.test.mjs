import test from "node:test";
import assert from "node:assert/strict";
import {resolveTrialProvider,publicTrialProviders,resolveHdHubStreams,defaultTrialProvider,isAppleBrowser} from "../lib/hdhub-trial.mjs";

const env={
  YM_HDHUB_TRIAL_ENABLED:"true",
  STREMIO_HDHUB_MANIFEST:"https://hdhub.example.com/config/manifest.json",
  STREMIO_PENGU_MANIFEST:"https://pengu.example.com/token/manifest.json",
  STREMIO_EXTRA_MANIFEST:"https://desi.example.com/manifest.json"
};

test("HDHub remains the default and test providers map to their existing manifest slots",()=>{
  assert.equal(resolveTrialProvider(undefined,env).manifest,env.STREMIO_HDHUB_MANIFEST);
  assert.equal(resolveTrialProvider("desiflix",env).manifest,env.STREMIO_EXTRA_MANIFEST);
  assert.equal(resolveTrialProvider("penguplay",env).manifest,env.STREMIO_PENGU_MANIFEST);
  assert.equal(resolveTrialProvider("desiflix",{...env,STREMIO_DESIFLIX_MANIFEST:"https://override.example.com/manifest.json"}).manifest,"https://override.example.com/manifest.json");
  assert.match(resolveTrialProvider("desiflix",{...env,STREMIO_EXTRA_MANIFEST:""}).manifest,/desitvhub/);
});

test("never treat a browser-supplied URL or unknown provider as a manifest",()=>{
  for(const id of ["https://other.example.com/manifest.json","__proto__","constructor","cloud","PENGU",""]) {
    assert.equal(resolveTrialProvider(id,env),null);
  }
  assert.equal(resolveTrialProvider("penguplay",{...env,STREMIO_PENGU_MANIFEST:""}),null);
  assert.equal(resolveTrialProvider("desiflix",{...env,STREMIO_DESIFLIX_MANIFEST:"http://bad.example.com/manifest.json"}),null);
});

test("the backup-only toggle preserves HDHub; main toggle disables every choice",()=>{
  const disabled={...env,YM_HDHUB_BACKUP_TEST_ENABLED:"false"};
  assert.deepEqual(publicTrialProviders(disabled),[{id:"hdhub",label:"HDHub"},{id:"apple-auto",label:"Apple"}]);
  assert.equal(resolveTrialProvider("desiflix",disabled),null);
  assert.equal(resolveTrialProvider("penguplay",disabled),null);
  assert.deepEqual(publicTrialProviders({...env,YM_HDHUB_TRIAL_ENABLED:"false"}),[]);
});

test("client provider choices contain only names, never manifest configurations",()=>{
  assert.deepEqual(publicTrialProviders(env),[
    {id:"hdhub",label:"HDHub"},{id:"desiflix",label:"DesiFlix"},{id:"penguplay",label:"PenguPlay"},{id:"apple-auto",label:"Apple"}
  ]);
  assert.equal(JSON.stringify(publicTrialProviders(env)).includes("https:"),false);
});

test("explicit provider lookup fetches only that provider for movies or episodes",async()=>{
  for (const id of ["hdhub","desiflix","penguplay"]) {
    const provider=resolveTrialProvider(id,env);
    const seen=[];
    const result=await resolveHdHubStreams({manifest:provider.manifest,ids:["tt123:2:3","tmdb:55:2:3"],mediaType:"series",fetcher:async url=>{
      seen.push(new URL(url)); return new Response(JSON.stringify({streams:[]}));
    }});
    assert.equal(result.streams.length,0);
    assert.equal(seen.length,2);
    for (const url of seen) {
      assert.equal(url.hostname,new URL(provider.manifest).hostname);
      assert.ok(url.pathname.includes("/stream/series/"));
    }
  }
});


test("Apple auto becomes the default only on iOS and macOS Safari; Windows retains HDHub",()=>{
  const safari="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15";
  const iphone="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";
  const ipad="Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Safari/604.1";
  const macChrome="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36";
  const windows="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36";
  for(const ua of [safari,iphone,ipad]){
    assert.equal(isAppleBrowser(ua),true);
    assert.equal(defaultTrialProvider(ua,env),"apple-auto");
  }
  for(const ua of [macChrome,windows]) assert.equal(defaultTrialProvider(ua,env),"hdhub");
  assert.equal(defaultTrialProvider(safari,{...env,YM_APPLE_AUTO_ENABLED:"false"}),"hdhub");
});

test("Apple auto uses each configured direct provider once and exposes none of their URLs",()=>{
  const all={...env,STREMIO_CLOUD_MANIFEST:"https://cloud.example.com/manifest.json",STREMIO_APPLE_MANIFEST:"https://apple.example.com/manifest.json",STREMIO_PLAVIO_MANIFEST:"https://plavio.example.com/manifest.json"};
  const apple=resolveTrialProvider("apple-auto",all);
  assert.equal(apple.compatibleOnly,true);
  assert.deepEqual(apple.sources.map(s=>s.id),["plavio","apple","cloud","hdhub","desiflix","penguplay"]);
  const dupe=resolveTrialProvider("apple-auto",{...all,STREMIO_APPLE_MANIFEST:all.STREMIO_PLAVIO_MANIFEST});
  assert.equal(dupe.sources.length,5);
  assert.equal(resolveTrialProvider("apple-auto",{...all,YM_APPLE_AUTO_ENABLED:"false"}),null);
  assert.equal(JSON.stringify(publicTrialProviders(all)).includes("manifest"),false);
});

test("Apple-auto filters known MKV and unknown containers before the visible limit",async()=>{
  const response={streams:[
    ...Array.from({length:65},(_,i)=>({url:"https://media.example.com/"+i+".mkv",name:"4K"})),
    {url:"https://media.example.com/file",name:"unknown"},
    {url:"https://media.example.com/playlist",contentType:"application/vnd.apple.mpegurl",name:"1080p"},
    {url:"https://media.example.com/video.mp4",name:"1080p"}
  ]};
  const result=await resolveHdHubStreams({manifest:env.STREMIO_HDHUB_MANIFEST,ids:["tt1"],mediaType:"movie",compatibleOnly:true,fetcher:async()=>new Response(JSON.stringify(response))});
  assert.deepEqual(result.streams.map(s=>s.format),["HLS","MP4"]);
});
