import test from "node:test";
import assert from "node:assert/strict";
import { manifestUrl, endpoint, loadCatalog, loadStreams, groupEvents } from "../lib/live-tv.mjs";

const manifest = manifestUrl("https://example.invalid/private-token/manifest.json?key=example");
const now = Date.parse("2026-12-08T15:00:00Z");
const catalog = (id, name) => ({ type: "sport", id, name });
const live = catalog("sports_live_now", "Live Now");
const cricket = catalog("sports_cricket", "Cricket");
const football = catalog("sports_football", "Football");
const today = catalog("sports_today", "Today");
const events = [
  {id: "sport:india/01", name: "India vs Australia", description: "International cricket ODI", released: "2026-12-08T14:00:00Z"},
  {id: "icc", name: "ICC T20 World Cup", released: "2026-12-09T14:00:00Z"},
  {id: "channel", name: "Sky Sports Cricket FHD"},
  {id: "ipl", name: "IPL 2027", status: "scheduled"},
];
const mocked = response => ({ok: true, json: async () => response});

test("manifest validates HTTPS and keeps private path and query; event ID encoded once", () => {
  assert.equal(manifestUrl("http://example.invalid/manifest.json"), null);
  assert.equal(manifestUrl("https://example.invalid/not-manifest.json"), null);
  assert.equal(manifestUrl("https://a:b@example.invalid/manifest.json"), null);
  assert.equal(endpoint(manifest, "stream", "sport:india/01?").toString(), "https://example.invalid/private-token/stream/sport/sport%3Aindia%2F01%3F.json?key=example");
});
test("catalog uses actual manifest ids, merges duplicates, keeps unknown distinct from live/upcoming", async () => {
  const requests = [];
  const result = await loadCatalog(manifest, async (url, options) => {
    requests.push(url);
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    if (url === manifest.href) return mocked({ catalogs: [live, cricket, today, football, { type:"movie", id:"ignore" }] });
    if (url.includes("sports_cricket")) return mocked({metas:events});
    if (url.includes("sports_live_now")) return mocked({metas:[events[0], {id:"football", name:"Football match"}]});
    if (url.includes("sports_today")) return mocked({metas:[events[0], events[1]]});
    if (url.includes("sports_football")) return mocked({metas:[{id:"football", name:"Football match"}]});
    throw new Error("Unexpected catalog");
  }, now);
  const group = id => result.groups.find(g => g.id === id).events;
  assert.equal(requests.length, 5);
  assert.equal(result.featured.id, events[0].id);
  assert.equal(group("all-cricket").length, 4);
  assert.equal(group("india").length, 1);
  assert.equal(group("icc").length, 1);
  assert.equal(group("ipl").length, 1);
  assert.equal(group("international").length, 2);
  assert.equal(group("cricket-live").length, 1);
  assert.equal(group("cricket-upcoming").length, 2);
  assert.equal(group("all-cricket").find(e => e.id === "channel").status, "unknown");
  assert.equal(group("other")[0].sport, "Football");
  assert.equal(result.partial, false);
  assert.doesNotMatch(JSON.stringify(result), /private-token|key=example/);
});
test("partial catalog failures preserve valid events; all failures reject", async () => {
  const response = await loadCatalog(manifest, async url => {
    if (url === manifest.href) return mocked({catalogs:[cricket, live]});
    if (url.includes("sports_cricket")) return mocked({metas:[events[0]]});
    throw new Error("mock failure");
  }, now);
  assert.equal(response.partial, true);
  assert.equal(response.featured, null);
  await assert.rejects(loadCatalog(manifest, async url => {
    if (url === manifest.href) return mocked({catalogs:[cricket]});
    throw new Error("mock failure");
  }));
});
test("no fictitious events, future date-only metadata not classified as scheduled", () => {
  const result = groupEvents([{catalog:cricket,metas:[{id:"date", name:"Cricket", releaseInfo:"2027", status:""}]}], now);
  assert.equal(result.featured, null);
  assert.equal(result.groups.find(g=>g.id==="cricket-upcoming").events.length,0);
  assert.equal(result.groups.find(g=>g.id==="all-cricket").events.length,1);
  assert.equal(groupEvents([], now).groups.every(g=>g.events.length===0),true);
});
test("stream resolver fetches fresh URLs, accepts notWebReady HLS, hides labels, rejects junk and duplicates", async () => {
  let counter=0;
  const diagnostics=[];
  const provider = async (url,options) => {
    assert.equal(options.cache,"no-store");
    assert.match(url,/stream\/sport\/sport%3Aindia%2F01\.json/);
    const fresh = "https://media.example.invalid/live.m3u8?temporary=" + ++counter;
    return mocked({streams:[{url:fresh,name:"Leaf (Strong) FHD",behaviorHints:{notWebReady:true}},
      {url:fresh,name:"Duplicate"},
      {url:"https://media.example.invalid/live2.m3u8",name:"HD"},
      {url:"https://media.example.invalid/video.mkv"},
      {url:"http://media.example.invalid/live.m3u8"},
      {externalUrl:"https://example.invalid/"}]});
  };
  const first=await loadStreams(manifest, events[0].id, provider, info=>diagnostics.push(info));
  const second=await loadStreams(manifest, events[0].id, provider);
  assert.deepEqual(first.map(s=>s.label),["Watch 1","Watch 2"]);
  assert.equal(first[0].quality,"1080p");
  assert.equal(first[0].format,"HLS");
  assert.equal(diagnostics[0].notWebReady,true);
  assert.notEqual(first[0].url,second[0].url);
  assert.doesNotMatch(JSON.stringify(first),/Leaf|HighFly|private-token/);
});
