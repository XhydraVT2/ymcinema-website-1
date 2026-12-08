import test from "node:test";
import assert from "node:assert/strict";
import { plavioManifest, plavioEndpoint, plavioHlsCandidate, resolvePlavioHls, appendPlavioHls, plavioSourceName, plavioAudioLabel } from "../lib/apple-plavio.mjs";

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
  const merged=appendPlavioHls(existing,result,2,20,false);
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


test("temporary labels reflect reported PikaShow and MovieDrive metadata; flag hides names", async () => {
  const result=await resolvePlavioHls(["tt1234567"],{value,fetcher:async()=>response([
    {url:"https://media.example.invalid/a.m3u8",name:"PikaShow · 1080p"},
    {url:"https://media.example.invalid/b.m3u8",description:"Source: Movie Drive"},
    {url:"https://media.example.invalid/c.m3u8",provider:"New Cinema"},
    {url:"https://media.example.invalid/d.m3u8",name:"1080p",description:"https://example.invalid/private?token=secret"},
  ])});
  const debug=appendPlavioHls([],result,1,20,true);
  assert.deepEqual(debug.streams.map(s=>s.label), [
    "Watch 1 · PikaShow · HLS test",
    "Watch 2 · MovieDrive · HLS test",
    "Watch 3 · New Cinema · HLS test",
    "Watch 4 · Source not reported · HLS test",
  ]);
  assert.equal(plavioSourceName({source:"https://example.invalid/?token=secret"}),null);
  assert.doesNotMatch(JSON.stringify(debug),/token=secret/);
  const hidden=appendPlavioHls([],result,1,20,false);
  assert.deepEqual(hidden.streams.map(s=>s.label),["Watch 1 · HLS test","Watch 2 · HLS test","Watch 3 · HLS test","Watch 4 · HLS test"]);
  assert.doesNotMatch(JSON.stringify(hidden),/PikaShow|MovieDrive|New Cinema|sourceName/);
  assert.deepEqual(debug.streams.map(s=>s.url), hidden.streams.map(s=>s.url));
});


test("audio labels use reported languages and versions without guessing", async () => {
  assert.equal(plavioAudioLabel({audioLanguages:["hi","eng"],name:"Dual Audio"}),"Hindi / English · Dual Audio");
  assert.equal(plavioAudioLabel({description:"Source: MovieDrive\nAudio: Tamil | Telugu"}),"Tamil / Telugu");
  assert.equal(plavioAudioLabel({name:"PikaShow · Hindi Dubbed · 1080p"}),"Hindi · Dubbed");
  assert.equal(plavioAudioLabel({title:"Film Name",name:"Multi Audio"}),"Multi Audio");
  assert.equal(plavioAudioLabel({name:"PikaShow 🇮🇳 1080p"}),null);
  assert.equal(plavioAudioLabel({url:"https://example.invalid/hindi.m3u8"}),null);
  assert.equal(plavioAudioLabel({title:"Hindi Medium"}),null);
  assert.equal(plavioAudioLabel({description:"English subtitles"}),null);
  const result=await resolvePlavioHls(["tt1234567"],{value,fetcher:async()=>response([
    {url:"https://media.example.invalid/hindi.m3u8",name:"PikaShow",audioLanguage:"hin"},
    {url:"https://media.example.invalid/unknown.m3u8",name:"MovieDrive"},
  ])});
  const shown=appendPlavioHls([],result,1,20,true);
  const hidden=appendPlavioHls([],result,1,20,false);
  assert.deepEqual(shown.streams.map(s=>s.audioLanguage),["Hindi","Language not reported"]);
  assert.deepEqual(shown.streams.map(s=>s.audioLanguage),hidden.streams.map(s=>s.audioLanguage));
});

test("unusual and deeply nested metadata never removes working HLS choices", async () => {
  // JSON.parse accepts deeply nested arrays which can overflow recursive label parsers.
  const nested = "[".repeat(3000) + '"hi"' + "]".repeat(3000);
  const raw = '{"streams":[{"url":"https://media.example.invalid/a.m3u8","name":"PikaShow · 1080p","audioLanguages":' + nested + '},{"url":"https://media.example.invalid/b.m3u8","name":"MovieDrive · 720p","language":{"code":"en","label":"English"}},{"url":"https://media.example.invalid/c.m3u8","audio":[null,7,true,{},["hi"]]}]}';
  const result = await resolvePlavioHls(["tt1234567"], {value, fetcher: async () => ({ok:true, text:async()=>raw})});
  assert.equal(result.state, "candidates");
  assert.deepEqual(result.streams.map(({url, quality, format}) => ({url,quality,format})), [
    {url:"https://media.example.invalid/a.m3u8",quality:"1080P",format:"HLS"},
    {url:"https://media.example.invalid/b.m3u8",quality:"720P",format:"HLS"},
    {url:"https://media.example.invalid/c.m3u8",quality:"Video",format:"HLS"},
  ]);
  const merged = appendPlavioHls([], result, 1, 20, true);
  assert.equal(merged.streams[0].audioLanguage, "Language not reported");
  assert.equal(merged.streams[1].audioLanguage, "English");
  assert.equal(merged.streams[2].audioLanguage, "Hindi");
});
