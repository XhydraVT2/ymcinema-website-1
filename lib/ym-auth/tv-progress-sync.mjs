/** Shared profile history protocol. Numeric TMDB title IDs, exact episode IDs,
 * milliseconds only. No provider or media URL is accepted or returned. */
export const PROGRESS_KEY=/^(movie:[1-9]\d{0,9}|tv:[1-9]\d{0,9}:[1-9]\d{0,3}:[1-9]\d{0,3})$/;
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
const image=s=>typeof s==='string'&&/^\/[A-Za-z0-9_.-]+$/.test(s)&&s.length<=250?s:'';
const imdb=s=>typeof s==='string'&&/^tt\d{1,15}$/.test(s)?s:'';
export const compatible=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&a>0&&b>0&&Math.abs(a-b)<=Math.max(5000,Math.min(120000,Math.round(Math.min(a,b)*.01)));
export function normalizeMedia(key,raw={}) {
 const [kind,id,season,episode]=key.split(':');
 return {kind,id:Number(id),title:text(raw?.title,250)||'Untitled',
  overview:text(raw?.overview,850),posterPath:image(raw?.posterPath),backdropPath:image(raw?.backdropPath),
  imdbId:imdb(raw?.imdbId),year:text(raw?.year,4),rating:Number.isFinite(raw?.rating)?Math.max(0,Math.min(10,raw.rating)):0,
  episodeTitle:text(raw?.episodeTitle,250),...(kind==='tv'?{season:Number(season),episode:Number(episode)}:{})};
}
export function normalizeCandidate(raw,now=Date.now()){
 if(!raw||typeof raw!=='object'||typeof raw.key!=='string'||!PROGRESS_KEY.test(raw.key)||
  !Number.isSafeInteger(raw.knownRevision)||raw.knownRevision<0||typeof raw.dirty!=='boolean')return null;
 if(raw.remove===true)return raw.knownRevision>0?{key:raw.key,knownRevision:raw.knownRevision,dirty:raw.dirty,remove:true}:null;
 const {position,duration,watchedAt}=raw;
 if(!Number.isSafeInteger(position)||!Number.isSafeInteger(duration)||position<0||duration<=0||
  duration>604800000||position>duration+1000||!Number.isSafeInteger(watchedAt)||watchedAt<=0||watchedAt>now+300000)return null;
 return {key:raw.key,knownRevision:raw.knownRevision,dirty:raw.dirty,imported:raw.imported===true,
  position:Math.min(position,duration),duration,watchedAt:Math.min(now,watchedAt),media:normalizeMedia(raw.key,raw.media)};
}
export function cloudRecord(raw){
 if(!raw||!PROGRESS_KEY.test(raw.record_key||'')||!Number.isSafeInteger(raw.revision)||raw.revision<1)return null;
 const updatedAtMs=Date.parse(raw.updated_at);
 if(!Number.isFinite(updatedAtMs))return null;
 const p=raw.payload||{};
 if(raw.deleted===true)return {key:raw.record_key,revision:raw.revision,deleted:true,updatedAtMs};
 if(!Number.isSafeInteger(p.position)||!Number.isSafeInteger(p.duration)||p.position<=0||p.duration<=0||
    p.duration>604800000||p.position>p.duration+1000)return null;
 return {key:raw.record_key,revision:raw.revision,deleted:false,updatedAtMs,
  position:Math.min(p.position,p.duration),duration:p.duration,media:normalizeMedia(raw.record_key,p.media)};
}
export function completed(c){return c.position>=c.duration*.95||c.duration-c.position<=30000;}
/** Cloud wins a revision conflict. First connection migrates the more recent
 * local history only when its observed playback is newer; never compares
 * percentage watched or simply selects the farthest position. */
export function decide(c,r){
 if(c.remove)return !r||r.deleted?'same':r.revision===c.knownRevision&&c.dirty?'delete':'pull';
 if(r&&!r.deleted&&!compatible(c.duration,r.duration))return 'different';
 const done=completed(c);
 if(r?.deleted&&done)return 'same';
 if(r&&!r.deleted&&Math.abs(c.position-r.position)<1000&&Math.abs(c.duration-r.duration)<1000)return 'same';
 if(c.imported)return r?'pull':'skip';
 if(!r)return c.knownRevision===0&&c.position>=30000&&!done?'push':'skip';
 if(c.position<30000&&!done)return 'pull';
 if(c.knownRevision>0){
  if(r.revision!==c.knownRevision)return 'pull';
  return c.dirty?(done?'delete':'push'):'pull';
 }
 if(c.watchedAt>r.updatedAtMs)return done?'delete':'push';
 return 'pull';
}
export function mutation(c,r,operation,id){
 const media={...c.media};
 if(r&&!r.deleted&&r.media){
  // Keep richer website title/artwork when native metadata is less complete.
  for(const field of ['overview','posterPath','backdropPath','imdbId','year','rating','episodeTitle'])
   if(!media[field]&&r.media[field])media[field]=r.media[field];
  if(r.media.title&&r.media.title!=='Untitled')media.title=r.media.title;
 }
 return {p_key:c.key,p_base_revision:r?.revision||0,p_mutation_id:id,
  p_deleted:operation==='delete',
  p_payload:operation==='delete'?{}:{media:{...media,watchedAt:c.watchedAt,syncOrigin:'tv'},position:c.position,duration:c.duration}};
}

/** Execute the merge through an injected, profile-scoped revision RPC. */
export async function exchange(items,load,write,uuid){
 let current=await load();
 const outcomes=[];let writes=0;
 for(const c of items){
  const r=current.get(c.key),action=decide(c,r);
  if(action==='push'||action==='delete'){
   if(writes>=10){outcomes.push({key:c.key,state:'deferred'});continue;}
   writes++;
   const data=await write(mutation(c,r,action,uuid()));
   outcomes.push({key:c.key,state:data?.ok?'pushed':data?.conflict?'conflict':'deferred',
    ...(data?.ok?{revision:data.revision}:{})});
  }else outcomes.push({key:c.key,state:action});
 }
 if(writes)current=await load();
 const keys=new Set(items.map(c=>c.key)),records=[];
 for(const r of current.values())if(keys.has(r.key))records.push(r);
 for(const r of current.values())if(!keys.has(r.key)&&!r.deleted&&records.length<160)records.push(r);
 return {ok:true,outcomes,records};
}
