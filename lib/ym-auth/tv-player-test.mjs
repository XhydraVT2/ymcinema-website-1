import {durationCompatible} from './tv-position-test.mjs';
export {durationCompatible} from './tv-position-test.mjs';
/** Isolated browser-player trial. No stream proxying, file downloads, or arbitrary URLs. */
const MAX_MS = 7 * 24 * 60 * 60 * 1000;
const ID = /^(?:tt[0-9]{1,12}|[1-9][0-9]{0,9})$/;
const IMDB = /^tt[0-9]{1,12}$/;
const TV_BRIDGE_HOST = 'cncverse.dpdns.org';
function int(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}
export function validateMedia(item) {
  if (!item || typeof item !== 'object' || !ID.test(String(item.id)) ||
      !['movie','tv'].includes(item.kind) || typeof item.title !== 'string' ||
      !int(item.positionMs,1,MAX_MS) || !int(item.durationMs,1,MAX_MS) ||
      item.positionMs >= item.durationMs) return null;
  const id = String(item.id);
  let key = item.kind+':'+id;
  if (item.kind==='tv') {
    if (!int(item.season,0,9999) || !int(item.episode,1,9999)) return null;
    key += ':'+item.season+':'+item.episode;
  }
  if (key!==item.key) return null;
  return {id, key, kind:item.kind,title:item.title.slice(0,160),season:item.kind==='tv'?item.season:null,
    episode:item.kind==='tv'?item.episode:null,positionMs:item.positionMs,durationMs:item.durationMs};
}
export function bridgeBase(value) {
  try {
    const u = new URL(String(value || '').trim());
    if (u.protocol!=='https:' || u.hostname!==TV_BRIDGE_HOST || u.username || u.password ||
        (u.port && u.port!=='443') || u.search || u.hash || u.pathname.length>512) return null;
    u.pathname = u.pathname.replace(/\/manifest\.json$/,'').replace(/\/+$/,'');
    return u;
  } catch {return null;}
}
export function bridgeEndpoint(base, item, imdb) {
  if (!IMDB.test(imdb) || !validateMedia(item)) throw new Error('Invalid media identity');
  const root=bridgeBase(base);
  if (!root) throw new Error('Bridge configuration invalid');
  const type=item.kind==='movie'?'movie':'series';
  const id=item.kind==='movie'?imdb:imdb+':'+item.season+':'+item.episode;
  root.pathname=root.pathname.replace(/\/+$/,'')+'/stream/'+type+'/'+encodeURIComponent(id)+'.json';
  return root.href;
}
// Reject local/private literals and non-HTTPS destinations. Media downloads are
// performed by the browser, never via a server-side URL fetch or proxy.
function browserUrl(value) {
  if (typeof value!=='string' || value.length>8192) return null;
  try {
    const u=new URL(value);
    if (u.protocol!=='https:' || u.username || u.password || (u.port&&u.port!=='443') ||
        !u.hostname.includes('.') || /^\d+(?:\.\d+){3}$/.test(u.hostname) ||
        /\.(?:local|internal|localhost|test|invalid)$/i.test(u.hostname) || u.hostname.endsWith('.')) return null;
    return u.href;
  } catch {return null;}
}
const languages = [
  ['Hindi',/\b(?:hindi|hin)\b/i], ['English',/\b(?:english|eng)\b/i],
  ['Tamil',/\b(?:tamil|tam)\b/i], ['Telugu',/\b(?:telugu|tel)\b/i],
  ['Malayalam',/\b(?:malayalam|mal)\b/i], ['Kannada',/\b(?:kannada|kan)\b/i],
  ['Punjabi',/\b(?:punjabi|pan)\b/i], ['Bengali',/\b(?:bengali|ben)\b/i],
  ['Spanish',/\b(?:spanish|spa)\b/i], ['Japanese',/\b(?:japanese|jpn)\b/i],
  ['Korean',/\b(?:korean|kor)\b/i]
];
function nonemptyHeaders(value) {
  return !!value && typeof value==='object' && Object.keys(value).length>0;
}
function requiresHeaders(s) {
  const hints=s.behaviorHints||{};
  return hints.notWebReady===true || nonemptyHeaders(s.proxyHeaders?.request) ||
    nonemptyHeaders(hints.proxyHeaders?.request) || nonemptyHeaders(s.headers)
    || nonemptyHeaders(s.requestHeaders);
}
function inferFormat(url,label) {
  const path=new URL(url).pathname.toLowerCase();
  if (/\.m3u8$/.test(path)) return 'hls';
  if (/\.(?:mp4|m4v)$/.test(path)) return 'mp4';
  if (/\.webm$/.test(path)) return 'webm';
  if (/\.mkv$/.test(path)) return 'mkv';
  if (/\.(?:mpd|avi|mov|ts|m2ts|zip|rar|torrent)$/.test(path)) return 'unsupported';
  if (/\bhls\b/i.test(label)) return 'hls';
  if (/\b(?:mp4|m4v)\b/i.test(label)) return 'mp4';
  if (/\bwebm\b/i.test(label)) return 'webm';
  if (/\b(?:mkv|matroska)\b/i.test(label)) return 'mkv';
  return 'unknown';
}
function quality(label) {
  if (/\b(?:2160p?|4k)\b/i.test(label)) return '4K';
  if (/\b1080p?\b/i.test(label)) return '1080p';
  if (/\b720p?\b/i.test(label)) return '720p';
  if (/\b480p?\b/i.test(label)) return '480p';
  return 'Auto';
}
const rank = {'1080p':0,'720p':1,'4K':2,'480p':3,Auto:4};
export function normalizeBridgeStreams(payload) {
  const list=Array.isArray(payload?.streams)?payload.streams:[];
  const seen=new Set(), streams=[];
  let skipped=0;
  for (const s of list.slice(0,100)) {
    if (!s || typeof s!=='object') continue;
    const url=browserUrl(s.url);
    const text=[s.name,s.title,s.description].filter(x=>typeof x==='string').join(' ').slice(0,4096);
    if (!url || requiresHeaders(s) || /download only|support the project/i.test(text)) {skipped++;continue;}
    if (seen.has(url)) continue;
    const format=inferFormat(url,text);
    if (format==='unsupported') {skipped++;continue;}
    seen.add(url);
    const declaredLang=languages.filter(([,re])=>re.test(text)).map(([name])=>name);
    const subtitles=[];
    for (const sub of (Array.isArray(s.subtitles)?s.subtitles:[]).slice(0,20)) {
      const subUrl=browserUrl(sub?.url);
      // Standard browser text tracks only; don't proxy subtitles or rewrite servers.
      if (!subUrl || !/\.vtt$/i.test(new URL(subUrl).pathname)) continue;
      const lang=String(sub.lang||'').toLowerCase();
      if (!/^[a-z]{2,3}(?:-[a-z]{2,4})?$/.test(lang)) continue;
      subtitles.push({url:subUrl,lang});
    }
    streams.push({url,format,quality:quality(text),audio:declaredLang,
      subtitleCount:Array.isArray(s.subtitles)?Math.min(s.subtitles.length,99):0,subtitles});
  }
  const formats={hls:0,mp4:1,webm:2,unknown:3,mkv:4};
  streams.sort((a,b)=>formats[a.format]-formats[b.format] || rank[a.quality]-rank[b.quality]);
  return {streams:streams.slice(0,15).map((s,i)=>({...s,label:'Source '+(i+1)})),skipped};
}
export function playerReply(item,positionMs,durationMs) {
  const valid=validateMedia(item);
  if (!valid || !int(positionMs,1,MAX_MS) || !int(durationMs,1,MAX_MS) ||
      positionMs>=durationMs || !durationCompatible(valid.durationMs,durationMs)) return null;
  return {key:valid.key,title:valid.title,positionMs,durationMs,source:'website-player-test'};
}
export async function resolveBridge({base,item,imdb,fetcher=fetch}) {
  const response=await fetcher(bridgeEndpoint(base,item,imdb),{
    headers:{Accept:'application/json'},cache:'no-store',redirect:'error',
    signal:AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Bridge unavailable');
  const contentLength=Number(response.headers.get('content-length')||0);
  if (contentLength>2*1024*1024) throw new Error('Bridge response too large');
  if(!response.body) throw new Error('Bridge response empty');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let size=0,text='';
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>2*1024*1024) {await reader.cancel();throw new Error('Bridge response too large');}
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
  } finally {reader.releaseLock();}
  return normalizeBridgeStreams(JSON.parse(text));
}
