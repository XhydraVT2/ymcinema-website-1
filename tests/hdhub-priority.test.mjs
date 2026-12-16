import test from "node:test";
import assert from "node:assert/strict";
import {mergeMoreStreams,readStreamResponse} from "../lib/more-streams.mjs";
import {smartCandidateOrder,priorityStartupOrder,createSmartRun,nextSmartIndex} from "../lib/hdhub-smart.mjs";
const c=(name,quality,format="MP4")=>({url:"https://media.example.com/"+name,quality,format});
test("HDHub stays first in the list, even when another provider offers 4K; duplicate files remain preferred",()=>{
  const merged=mergeMoreStreams([c("h1","720P"),c("h2","1080P")],[c("b1","4K"),c("h2","1080P")],[c("apple","1080P","HLS")]);
  assert.deepEqual(merged.map(x=>[x.url.split("/").at(-1),x.preferred,x.label]),[["h2",true,"Watch 01"],["h1",true,"Watch 02"],["b1",false,"Watch 03"],["apple",false,"Watch 04"]]);
  assert.deepEqual(smartCandidateOrder(merged,false,false,true,true),[0,1,2,3]);
});
test("startup reserves two backup slots and honors Apple format restrictions",()=>{
  const merged=mergeMoreStreams([c("h1","4K","MKV"),c("h2","1080P"),c("h3","720P"),c("h4","480P")],[c("b1","4K"),c("b2","1080P")]);
  const ranked=smartCandidateOrder(merged,true,false,true,true);
  assert.deepEqual(ranked,[1,2,3,4,5]);
  const order=priorityStartupOrder(ranked,merged);
  assert.deepEqual(order,[1,2,4,5,3]);
  const run=createSmartRun(order,100,true); run.pending=false;
  for(const [from,to] of [[1,2],[2,4],[4,5]]) assert.equal(nextSmartIndex(run,from,101),to);
  assert.equal(nextSmartIndex(run,5,102),null);
});
test("no HDHub or failed provider still leaves existing choices available",async()=>{
  const failed=await readStreamResponse(()=>{throw new Error("unavailable")},null);
  const backup=await readStreamResponse(()=>Response.json({streams:[c("b","1080P")]}),null);
  const merged=mergeMoreStreams(failed,backup);
  assert.equal(merged.length,1);assert.equal(merged[0].preferred,false);
  assert.deepEqual(priorityStartupOrder(smartCandidateOrder(merged,false,false,true,true),merged),[0]);
});
