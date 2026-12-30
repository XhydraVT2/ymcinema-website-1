import test from 'node:test';
import assert from 'node:assert/strict';
import {bridgeBase,bridgeEndpoint,validateMedia,normalizeBridgeStreams,durationCompatible,playerReply,resolveBridge} from '../lib/ym-auth/tv-player-test.mjs';
const base='https://cncverse.dpdns.org/test-config';
const movie={id:'tt12345',kind:'movie',key:'movie:tt12345',title:'Test Movie',positionMs:3600000,durationMs:10800000};
const episode={id:'123',kind:'tv',key:'tv:123:2:3',title:'Test series',season:2,episode:3,positionMs:1200000,durationMs:2800000};
test('uses the TV bridge path and canonical IMDb movie/episode keys',()=>{
  assert.equal(bridgeEndpoint(base,movie,'tt12345'),base+'/stream/movie/tt12345.json');
  assert.equal(bridgeEndpoint(base+'/manifest.json',episode,'tt789'),base+'/stream/series/tt789%3A2%3A3.json');
  assert.equal(bridgeBase('http://cncverse.dpdns.org'),null);
  assert.equal(bridgeBase('https://example.com'),null);
  assert.equal(bridgeBase(base+'?key=secret'),null);
  assert.equal(validateMedia({...episode,key:'tv:123:2:4'}),null);
});
test('returns only direct browser-testable URLs, without provider labels or unsupported headers',()=>{
  const result=normalizeBridgeStreams({streams:[
    {url:'https://cdn.example.com/video.mp4',name:'External provider name 1080p Hindi',title:'Movie English'},
    {url:'https://cdn.example.com/live.m3u8',title:'720p Hindi'},
    {url:'https://cdn.example.com/other.mkv',title:'4K'},
    {url:'https://cdn.example.com/video.mp4',name:'duplicate'},
    {url:'https://cdn.example.com/secret.mp4',proxyHeaders:{request:{Cookie:'x'}}},
    {url:'https://cdn.example.com/blocked.mp4',behaviorHints:{notWebReady:true}},
    {url:'https://cdn.example.com/notweb.mp4',behaviorHints:{proxyHeaders:{request:{Referer:'hidden'}}}},
    {url:'https://127.0.0.1/private.mp4'},
    {url:'http://cdn.example.com/insecure.mp4'},
    {url:'https://cdn.example.com/download.zip'}
  ]});
  assert.equal(result.streams.length,3);
  assert.equal(result.streams[0].format,'hls');
  assert.equal(result.streams[1].quality,'1080p');
  assert.deepEqual(result.streams[1].audio,['Hindi','English']);
  assert.equal(result.streams[1].label,'Source 2');
  assert.doesNotMatch(JSON.stringify(result),/External provider name|hidden|Cookie|secret\.mp4/);
});
test('real browser position replaces the test reply only for compatible durations',()=>{
  assert.equal(durationCompatible(movie.durationMs,10810000),true);
  assert.equal(durationCompatible(movie.durationMs,7200000),false);
  assert.equal(durationCompatible(movie.durationMs,Infinity),false);
  assert.equal(playerReply(movie,3900000,10810000).positionMs,3900000);
  assert.equal(playerReply(movie,3900000,7200000),null);
  assert.equal(playerReply(movie,10800000,10800000),null);
  assert.equal(playerReply(movie,-1,10800000),null);
});
test('server resolver performs a bounded JSON request and never fetches media bytes',async()=>{
  let called;
  const fake=async(url,opts)=>{
    called={url,opts};
    return new Response(JSON.stringify({streams:[{url:'https://cdn.example.com/test.mp4',name:'1080p Hindi'}]}),
      {headers:{'content-type':'application/json'}});
  };
  const result=await resolveBridge({base,item:movie,imdb:'tt12345',fetcher:fake});
  assert.equal(called.url,base+'/stream/movie/tt12345.json');
  assert.equal(called.opts.redirect,'error');
  assert.equal(result.streams[0].url,'https://cdn.example.com/test.mp4');
  assert.equal(result.streams[0].format,'mp4');
  await assert.rejects(resolveBridge({base,item:movie,imdb:'tt12345',fetcher:async()=>new Response('too large',{headers:{'content-length':'3000000'}})}));
});
