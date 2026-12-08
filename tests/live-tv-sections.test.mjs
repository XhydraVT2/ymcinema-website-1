import test from "node:test";
import assert from "node:assert/strict";
import { organizeLiveTv } from "../lib/live-tv-sections.mjs";

const item = (id, sport) => ({ id, sport, title: id, status: "live", start: null });
test("cricket stays first; known and discovered sports get dedicated sections", () => {
  const cricket = { id: "all-cricket", title: "All Cricket", events: [item("cricket", "Cricket")] };
  const other = { id: "other", title: "Other Sports", events: [
    item("tennis", "Tennis"), item("football", "Football"), item("nfl", "American Football"),
    item("basketball", "Basketball"), item("motor", "Motor Sports"), item("other", "Sports"), item("unique", "Volleyball")
  ] };
  const {tabs, sections}=organizeLiveTv([cricket, other]);
  assert.deepEqual(tabs.map(t=>t.label),["All Sports","Cricket","Football","Tennis","Basketball","American Football","Motor Sports","Volleyball","Other Sports"]);
  assert.equal(sections[0].id,"all-cricket");
  assert.equal(sections.find(s=>s.sportId==="football").events[0].id,"football");
  assert.equal(sections.find(s=>s.sportId==="american-football").events[0].id,"nfl");
  assert.equal(sections.find(s=>s.sportId==="tennis").events[0].id,"tennis");
  assert.equal(sections.flatMap(s=>s.events).length,8);
});
test("empty categories do not create fictional tabs, aliases deduplicate", () => {
  const groups=[{id:"cricket-live",title:"Cricket Live Now",events:[]},{id:"other",title:"Other Sports",events:[item("one","soccer"),item("one","Football"),item("two","sports_tennis")]}];
  const {sections,tabs}=organizeLiveTv(groups);
  assert.deepEqual(tabs.map(t=>t.label),["All Sports","Football","Tennis"]);
  assert.equal(sections[0].events.length,1);
  assert.equal(sections[1].events[0].id,"two");
  assert.deepEqual(organizeLiveTv([]),{sections:[],tabs:[{id:"all",label:"All Sports"}]});
});
