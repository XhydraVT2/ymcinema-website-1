import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {smartOrder,nextSmartWatch,readPreferredWatch,rememberWatch,resumeAcknowledged,SMART_RESUME_TIMEOUT_MS} from '../lib/ym-auth/smart-resume.mjs';
import {durationCompatible} from '../lib/ym-auth/tv-position-test.mjs';
import {VIEWER_PROFILE_KEY} from '../lib/ym-auth/viewer-profiles.mjs';

test('Smart Resume tries each auto-seek Watch once, remembers only eligible sources',()=>{
  assert.deepEqual(smartOrder(true,null),[0,3,4,5]);
  assert.deepEqual(smartOrder(false,0),[3,4,5]);
  assert.deepEqual(smartOrder(true,4),[4,0,3,5]);
  assert.deepEqual(smartOrder(true,2),[0,3,4,5]);
  const order=smartOrder(true,4);
  assert.deepEqual(order.map((_,index)=>nextSmartWatch({order,index})),[0,3,5,null]);
  assert.equal(SMART_RESUME_TIMEOUT_MS,20000);
});

test('only real near-target timestamps qualify, not zero, far ahead, or iframe load',()=>{
  assert.equal(resumeAcknowledged(0,3974),false);
  assert.equal(resumeAcknowledged(3974,3974),true);
  assert.equal(resumeAcknowledged(3960,3974),true);
  assert.equal(resumeAcknowledged(3989,3974),true);
  assert.equal(resumeAcknowledged(3990,3974),false);
  assert.equal(resumeAcknowledged(5000,3974),false);
  assert.equal(resumeAcknowledged(NaN,3974),false);
});

test('working Watch preference is scoped to browser profile and exact episode',()=>{
  const values=new Map();
  const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
  rememberWatch(storage,'p1','tv:42:1:2',4);
  assert.equal(readPreferredWatch(storage,'p1','tv:42:1:2'),4);
  assert.equal(readPreferredWatch(storage,'p2','tv:42:1:2'),null);
  assert.equal(readPreferredWatch(storage,'p1','tv:42:1:3'),null);
  rememberWatch(storage,'p1','tv:42:1:2',2);
  assert.equal(readPreferredWatch(storage,'p1','tv:42:1:2'),4);
  assert.equal(readPreferredWatch({getItem(){throw Error('denied')}},'p1','movie:42'),null);
});

// Exercise the real hook with a deterministic, lightweight hook/event harness.
// No external player or account is contacted and all progress is mocked.
function harness({key='movie:42',origin='tv',position=3974000,duration=12146000}={}){
  const hookSource=readFileSync(new URL('../lib/ym-auth/usePlay4uResume.js',import.meta.url),'utf8')
    .replace(/^import .*;$/gm,'').replace(/^export /gm,'');
  let cursor=0,profile='profile-a',pendingEffects=[];
  const slots=[],listeners=new Map(),results=[],writes=[],commands=[];
  let row={revision:4,deleted:false,payload:{position,duration,media:{syncOrigin:origin}}};
  let deferred=null;
  const eventTarget={
    addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
    removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn)
  };
  const createFrame=()=>({postMessage:(msg,origin)=>commands.push({msg,origin})});
  const frame={current:{contentWindow:createFrame()}};
  const useRef=initial=>{const n=cursor++;return slots[n]??(slots[n]={current:initial});};
  const useState=initial=>{const ref=useRef(initial);return [ref.current,v=>{ref.current=typeof v==='function'?v(ref.current):v;}];};
  const useEffect=(fn,deps)=>{
    const n=cursor++,slot=slots[n];
    if(!slot || deps.some((v,i)=>v!==slot.deps[i])){
      pendingEffects.push(()=>{slot?.cleanup?.();slots[n]={deps,cleanup:fn()};});
    }
  };
  const respond=record=>({ok:true,json:async()=>({record})});
  const context=vm.createContext({useRef,useState,useEffect,VIEWER_PROFILE_KEY,durationCompatible,resumeAcknowledged,
    URLSearchParams,AbortSignal,crypto,Promise,console,window:eventTarget,document:{...eventTarget,visibilityState:'visible'},
    sessionStorage:{getItem:()=>JSON.stringify({profileId:profile})},setInterval:()=>123,clearInterval:()=>{},
    fetch:async(_url,opts)=>{
      if(opts.method==='POST'){
        const body=JSON.parse(opts.body);writes.push(body);return {ok:true,json:async()=>({revision:5,deleted:false})};
      }
      if(deferred){const d=deferred;deferred=null;return d.promise;}
      return respond(row);
    }});
  const useHook=vm.runInContext(hookSource+'\nusePlay4uResume;',context);
  function render(provider='play4u',active=false,attemptId=0){
    cursor=0;
    const hook=useHook({key,media:{title:'Example'},active,frame,provider,attemptId,onResult:r=>results.push(r)});
    const tasks=pendingEffects;pendingEffects=[];tasks.forEach(fn=>fn());
    return hook;
  }
  function message(origin,data,source=frame.current.contentWindow){
    for(const fn of [...(listeners.get('message')||[])])fn({origin,data,source});
  }
  return {render,message,frame,results,writes,commands,
    replaceFrame(){const old=frame.current.contentWindow;frame.current={contentWindow:createFrame()};return old;},
    changeProfile(id){profile=id;},
    setRow(r){row=r;},
    deferRead(){let resolve;const promise=new Promise(r=>resolve=r);deferred={promise};return ()=>resolve(respond(row));}
  };
}

test('failed Watch 1 cannot replace TV progress; next source must confirm the same position',async()=>{
  const h=harness();
  let hook=h.render();
  const first=await hook.prepare(false,'play4u',{smart:true});
  assert.equal(first.seconds,3974);
  hook=h.render('play4u',true,1);
  hook.onPlayerLoad();
  assert.equal(h.results.length,0);
  h.message('https://play4u.org',{type:'PLAYER_EVENT',currentTime:4,duration:12146,paused:true});
  await hook.close();
  assert.equal(h.writes.length,0);
  const prepared=await hook.prepare(false,'vidzen',{smart:true});
  assert.equal(prepared.seconds,3974);
  const oldFrame=h.replaceFrame();
  hook=h.render('vidzen',true,2);
  h.message('https://vidzen.fun',{type:'timeupdate',currentTime:3974,duration:12146},oldFrame);
  h.message('https://play4u.org',{type:'PLAYER_EVENT',currentTime:3974,duration:12146});
  h.message('https://vidzen.fun',{type:'timeupdate',currentTime:3974,duration:12146,mediaId:99});
  assert.equal(h.results.length,0);
  h.message('https://vidzen.fun',{type:'timeupdate',currentTime:3,duration:12146});
  assert.equal(h.commands.at(-1).msg.command,'seek');
  assert.equal(h.commands.at(-1).msg.time,3974);
  assert.equal(h.writes.length,0);
  h.message('https://vidzen.fun',{type:'pause',currentTime:3975,duration:12146,paused:true});
  await hook.close();
  assert.equal(h.results.length,1);
  assert.equal(h.results[0].state,'confirmed');
  assert.equal(h.results[0].id,prepared.id);
  assert.equal(h.writes.length,1);
  assert.equal(h.writes[0].position,3975000);
  assert.equal(h.writes[0].revision,4);
});

test('a materially different duration is rejected even when the time matches',async()=>{
  const h=harness({origin:'website'});
  let hook=h.render();
  await hook.prepare(false,'play4u',{smart:true});
  hook=h.render('play4u',true,1);
  h.message('https://play4u.org',{type:'PLAYER_EVENT',currentTime:3974,duration:7200,paused:true});
  await hook.close();
  assert.equal(h.results.length,1);
  assert.equal(h.results[0].reason,'different-length');
  assert.equal(h.writes.length,0);
});

test('Watch 5 unsupported timeline requests fallback without a progress write',async()=>{
  const h=harness({key:'tv:42:2:3'});
  let hook=h.render();
  await hook.prepare(false,'nxsha',{smart:true});
  hook=h.render('nxsha',true,1);
  const data={type:'nxsha:history',version:1,historyId:'ym:tv:42:2:3',sessionId:'sid',sequence:1,event:'unsupported',media:{type:'tv',id:42,season:2,episode:3}};
  h.message('https://nxsha.space',{...data,media:{...data.media,episode:4}});
  assert.equal(h.results.length,0);
  h.message('https://nxsha.space',data);
  await hook.close();
  assert.equal(h.results[0].reason,'unsupported');
  assert.equal(h.writes.length,0);
});

test('stop during pending preparation discards the stale async result',async()=>{
  const h=harness();
  const hook=h.render();
  const release=h.deferRead();
  const pending=hook.prepare(false,'play4u',{smart:true});
  // let prepare reach the mocked network request
  await new Promise(resolve=>setImmediate(resolve));
  await hook.close();
  release();
  const result=await pending;
  assert.equal(result.cancelled,true);
  assert.equal(h.writes.length,0);
});

test('new titles preserve the existing default source, and explicit restart opts out',async()=>{
  const h=harness({position:0});
  let hook=h.render();
  const chosen=await hook.prepare(false,'cinevu',{select:(seconds)=>({provider:seconds>0?'vidzen':'cinevu',smart:seconds>0})});
  assert.equal(chosen.provider,'cinevu');
  assert.equal(chosen.smart,false);
  assert.equal(chosen.seconds,0);
  const another=harness();
  hook=another.render();
  const restarted=await hook.prepare(true,'play4u',{smart:true});
  assert.equal(restarted.seconds,0);
  assert.equal(restarted.smart,false);
});
