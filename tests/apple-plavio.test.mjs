import test from "node:test";
import assert from "node:assert/strict";
import { plavioManifest, plavioEndpoint, plavioHlsCandidate, resolvePlavioHls, appendPlavioHls } from "../lib/apple-plavio.mjs";

const value = "https://hd.plavio.site/u/example-private/manifest.json";
const response = streams => ({ ok:true, text:async()=>JSON.stringify({streams}) });

test("private Plavio config validates host and movie stream URL", () => {
  const manifest = plavioManifest(value);
  assert.equal(plavioEndpoint(manifest, "tt1234567").href, "https://hd.plavio.site/u/example-private/stream/movie/tt1234567.json");
  assert.equal(plavioEndpoint(manifest, "tmdb:789").href, "https://hd.plavio.site/u/example-private/stream/movie/tmdb%3A789.json");
  assert.throws(()=>plavioEndpoint(manifest,"tt123:1:2"));
  assert.equal(plavioManifest("https://other.invalid/u/example/manifest.json"),null);
  assert.equal(plavioManifest("http://hd.plavio.site/manifest.json"),null);
});

test("only direct HTTPS HLS candidates are selected; non-HLS entries are excluded", () => {
  assert.deepEqual(plavioHlsCandidate({url:"https://media.example.invalid/live.m3u8?token=temporary", name:"FHD", behaviorHints:{notWebReady:true}}),{
    url:"https://media.example.invalid/live.m3u8?token=temporary",quality:"1080P",format:"HLS"
  });
  assert.equal(plavioHlsCandidate({url:"https://media.example.invalid/open?format=hls"}).format,"HLS");
  assert.equal(plavioHlsCandidate({url:"https://media.example.invalid/open",mimeType:"application/vnd.apple.mpegurl"}).format,"HLS");
  for(const stream of [
    {url:"https://media.example.invalid/movie.mp4",name:"HLS"},
    {url:"https://media.example.invalid/movie.mkv"},
    {url:"https://media.example.invalid/open"},
    {url:"http://media.example.invalid/live.m3u8"},
    {externalUrl:"https://media.example.invalid/live.m3u8"},
    {infoHash:"abcd"},
  ]) assert.equal(plavioHlsCandidate(stream),null);
});

test("fresh requests for IMDb and TMDB IDs; duplicates removed and legacy options untouched",async()=>{
  const calls=[];
  const result=await resolvePlavioHls(["tt1234567","tmdb:789"],{value,fetcher:async (url,opts)=>{
    calls.push(url);
    assert.equal(opts.cache,"no-store");
    assert.equal(opts.redirect,"error");
    return response([{url:"https://media.example.invalid/one.m3u8",title:"1080p"},
      {url:"https://media.example.invalid/file.mp4"},
      {url:"https://media.example.invalid/two.m3u8",title:"720p"}]);
  }});
  assert.equal(calls.length,2);
  assert.equal(result.state,"candidates");
  assert.equal(result.streams.length,2);
  const existing=[{url:"https://media.example.invalid/one.m3u8",label:"Watch 1",provider:"PenguPlay"}];
  const merged=appendPlavioHls(existing,result,2);
  assert.equal(merged.streams.length,1);
  assert.equal(merged.streams[0].label,"Watch 2 · HLS test");
  assert.equal(existing[0].label,"Watch 1");
  assert.equal(merged.hlsTest.count,1);
  assert.doesNotMatch(JSON.stringify(merged),/example-private|Plavio/);
});

test("distinguishes no HLS, failed lookups, partial errors and disabled config",async()=>{
  const ids=["tt1234567","tmdb:789"];
  const none=await resolvePlavioHls(ids,{value,fetcher:async()=>response([{url:"https://media.example.invalid/file.mp4"}])});
  assert.equal(none.state,"none");
  const partial=await resolvePlavioHls(ids,{value,fetcher:async url=>{ if(url.includes("tmdb%3A")) throw Error("mock"); return response([]); }});
  assert.equal(partial.state,"partial");
  const failure=await resolvePlavioHls(ids,{value,fetcher:async()=>({ok:false,status:503})});
  assert.equal(failure.state,"unavailable");
  const disabled=await resolvePlavioHls(ids,{value:"",fetcher:async()=>{throw Error("must not fetch");}});
  assert.equal(disabled.state,"not-configured");
  assert.equal(appendPlavioHls([{url:"https://media.example.invalid/one.m3u8"}],{state:"candidates",streams:[{url:"https://media.example.invalid/one.m3u8"}]},2).hlsTest.state,"duplicate");
});

test("series requests use the selected season and episode with IMDb and TMDB IDs", async () => {
  const manifest = plavioManifest(value);
  assert.equal(plavioEndpoint(manifest, "tt1234567:2:5", "series").href, "https://hd.plavio.site/u/example-private/stream/series/tt1234567%3A2%3A5.json");
  assert.equal(plavioEndpoint(manifest, "tmdb:789:0:1", "series").href, "https://hd.plavio.site/u/example-private/stream/series/tmdb%3A789%3A0%3A1.json");
  for (const id of ["tt1234567", "tt1234567:1:0", "tt1234567:-1:1", "tmdb:789:2:5/extra"]) {
    assert.throws(() => plavioEndpoint(manifest, id, "series"));
  }
  assert.throws(() => plavioEndpoint(manifest, "tt1234567", "other"));
  const calls = [];
  const result = await resolvePlavioHls(["tt1234567:2:5","tmdb:789:2:5","tt1234567"], {
    value, mediaType: "series", fetcher: async (url, options) => {
      calls.push(url);
      assert.equal(options.cache, "no-store");
      return response([{url:"https://media.example.invalid/episode.m3u8",title:"1080p"}, {url:"https://media.example.invalid/episode.mkv",title:"1080p"}]);
    },
  });
  assert.equal(result.state, "candidates");
  assert.equal(result.streams.length, 1);
  assert.deepEqual(calls, [
    "https://hd.plavio.site/u/example-private/stream/series/tt1234567%3A2%3A5.json",
    "https://hd.plavio.site/u/example-private/stream/series/tmdb%3A789%3A2%3A5.json",
  ]);
  assert.equal(appendPlavioHls([], result, 1).streams[0].label, "Watch 1 · HLS test");
});
