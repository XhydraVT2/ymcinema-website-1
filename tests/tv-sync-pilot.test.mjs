import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSnapshot,createReply} from '../lib/ym-auth/tv-sync-pilot.mjs';
const movie={key:'movie:tt1234567',id:'tt1234567',kind:'movie',title:'Test movie',positionMs:120000,durationMs:720000};
const episode={key:'tv:123:1:2',id:'123',kind:'tv',title:'Test series',season:1,episode:2,positionMs:1000,durationMs:8000};
test('movie and episode progress preserve exact millisecond positions',()=>{
 const snapshot=normalizeSnapshot({progress:[movie,episode],watchlist:[]});
 assert.equal(snapshot.progress[1].positionMs,1000);
 assert.deepEqual(createReply(snapshot,episode.key),{key:episode.key,title:episode.title,positionMs:1000,durationMs:8000});
});
test('invalid media, keys, provider URLs and invalid times rejected or stripped',()=>{
 assert.equal(normalizeSnapshot({progress:[{...movie,key:'movie:999'}],watchlist:[]}),null);
 assert.equal(normalizeSnapshot({progress:[{...movie,positionMs:0}],watchlist:[]}),null);
 assert.equal(normalizeSnapshot({progress:[{...movie,positionMs:900000}],watchlist:[]}),null);
 assert.equal(normalizeSnapshot({progress:[{...episode,episode:0}],watchlist:[]}),null);
 const snapshot=normalizeSnapshot({progress:[{...movie,streamUrl:'https://example.invalid/private'}],watchlist:[]});
 assert.equal(snapshot.progress[0].streamUrl,undefined);
 assert.equal(createReply(snapshot,'movie:999'),null);
});
test('duplicate records and overlarge snapshots rejected',()=>{
 assert.equal(normalizeSnapshot({progress:[movie,movie],watchlist:[]}),null);
 assert.equal(normalizeSnapshot({progress:Array(11).fill(movie),watchlist:[]}),null);
 assert.deepEqual(normalizeSnapshot({progress:[],watchlist:[]}),{progress:[],watchlist:[]});
});
