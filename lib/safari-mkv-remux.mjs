// Opt-in browser experiment: copy compressed MKV packets into fragmented MP4.
// No video transcoding, server-side media proxy or provider URL logging.
import { Input, MATROSKA, UrlSource, BlobSource, Output, Mp4OutputFormat, AppendOnlyStreamTarget, Conversion } from "mediabunny";

export const MKV_STARTUP_MS = 35000;
const KEEP_BEHIND = 25;
const BUFFER_AHEAD = 30;
const CACHE_BYTES = 16 * 1024 * 1024;
// Normal browser policy: only our real site origin is disclosed on cross-origin
// HTTPS requests. Never forge a provider referrer or send third-party cookies.
export const MKV_REQUEST_INIT = Object.freeze({
  credentials: "omit",
  referrerPolicy: "strict-origin-when-cross-origin",
});

class TrialError extends Error {
  constructor(message) { super(message); this.name = "MkvTrialError"; }
}
const abortError = () => new DOMException("Playback cancelled", "AbortError");

export function selectMediaSource(scope = globalThis) {
  // iPhone supports ManagedMediaSource rather than traditional MSE.
  for (const ctor of [scope.ManagedMediaSource, scope.MediaSource]) {
    if (typeof ctor === "function" && typeof ctor.isTypeSupported === "function") return ctor;
  }
  return null;
}

export function mp4Mime(videoCodec, audioCodec) {
  const valid = s => typeof s === "string" && /^[a-zA-Z0-9._-]{1,90}$/.test(s);
  if (!valid(videoCodec) || (audioCodec && !valid(audioCodec))) return null;
  return 'video/mp4; codecs="' + [videoCodec, audioCodec].filter(Boolean).join(", ") + '"';
}

export async function prepareMkvCopy(input, supports, writable, onStage=()=>{}) {
  onStage("track metadata");
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) throw new TrialError("MKV trial: no video track was found.");
  const videoCodec = await videoTrack.getCodecParameterString();
  const audioTracks = await input.getAudioTracks();
  const primaryAudio = await input.getPrimaryAudioTrack();
  onStage("codec selection");
  const ordered = [...(primaryAudio ? [primaryAudio] : []), ...audioTracks.filter(t => t.id !== primaryAudio?.id)];
  let audioTrack = null, mime = null, audioCodec = null;
  const encounteredAudio = [];
  if (ordered.length) {
    for (const track of ordered) {
      const codec = await track.getCodecParameterString();
      if (!codec) continue;
      if (/^[a-zA-Z0-9._-]{1,90}$/.test(codec)) encounteredAudio.push(codec);
      const candidate = mp4Mime(videoCodec, codec);
      if (candidate && supports(candidate)) {
        audioTrack = track; mime = candidate; audioCodec = codec; break;
      }
    }
    if (!audioTrack) throw new TrialError("MKV trial [CODECS]: Safari cannot play this video's original video/audio codecs together. Video: "+(/^[a-zA-Z0-9._-]{1,90}$/.test(videoCodec || "")?videoCodec:"unknown")+"; audio: "+(encounteredAudio.slice(0,6).join(", ")||"unknown")+".");
  } else {
    mime = mp4Mime(videoCodec, null);
    if (!mime || !supports(mime)) throw new TrialError("MKV trial: Safari does not support the video codec.");
  }

  onStage("remux setup");
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "fragmented", minimumFragmentDuration: 1 }),
    target: new AppendOnlyStreamTarget(writable),
  });
  const conversion = await Conversion.init({
    input, output, tracks: "all",
    video: track => ({ discard: track.id !== videoTrack.id }),
    audio: track => ({ discard: track.id !== audioTrack?.id }),
    copy: { mode: "forced" },
    tags: {}, showWarnings: false,
  });
  const included = conversion.utilizedTracks.map(track => track.id);
  if (!conversion.isValid || !included.includes(videoTrack.id) || (audioTrack && !included.includes(audioTrack.id))) {
    await conversion.cancel().catch(() => {});
    throw new TrialError("MKV trial: these tracks cannot be copied to fragmented MP4 without re-encoding.");
  }
  return { conversion, mime, videoCodec, audioCodec, audioTrackNumber: audioTrack?.number ?? null };
}

// Clamp user seeks to a currently buffered range. This first trial deliberately
// does not claim random-access seeking into portions that have not been remuxed.
export function nearestBufferedTime(ranges, target) {
  if (!ranges?.length || !Number.isFinite(target)) return null;
  let nearest = null, distance = Infinity;
  for (let i=0; i<ranges.length; i++) {
    const start = ranges.start(i), end = ranges.end(i);
    if (target >= start && target <= end) return target;
    for (const point of [start, Math.max(start, end - 0.15)]) {
      const delta = Math.abs(point-target);
      if (delta < distance) { nearest = point; distance = delta; }
    }
  }
  return nearest;
}

function waitEvent(target, event, signal, errorEvents = ["error"]) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const clear = () => {
      target.removeEventListener(event, success);
      for (const name of errorEvents) target.removeEventListener(name, fail);
      signal.removeEventListener("abort", abort);
    };
    const success = () => { clear(); resolve(); };
    const fail = () => { clear(); reject(new TrialError("MKV trial: the browser rejected the media fragments.")); };
    const abort = () => { clear(); reject(abortError()); };
    target.addEventListener(event, success, {once:true});
    for (const name of errorEvents) target.addEventListener(name, fail, {once:true});
    signal.addEventListener("abort", abort, {once:true});
  });
}
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const finish = () => { signal.removeEventListener("abort", abort); resolve(); };
    const timer = setTimeout(finish, ms);
    const abort = () => { clearTimeout(timer); reject(abortError()); };
    signal.addEventListener("abort", abort, {once:true});
  });
}
function updateBuffer(buffer, action, signal) {
  if (signal.aborted) throw abortError();
  const pending = waitEvent(buffer, "updateend", signal, ["error","abort"]);
  // Synchronous exceptions cannot leave an unobserved event promise.
  try { action(); } catch (error) { pending.catch(()=>{}); throw error; }
  return pending;
}

// Only fixed status categories and numeric HTTP codes are surfaced. Raw
// exception messages can contain signed URLs and must stay out of screenshots.
export function mkvFailureMessage(error, state = {}) {
  if (error?.name === "MkvTrialError") return error.message;
  if (error?.name === "QuotaExceededError") return "MKV trial [BUFFER]: Safari's media buffer ran out of memory.";
  if (state.network === "request-failed") {
    return "MKV trial [NETWORK]: Safari could not fetch the media bytes. Possible CORS, network or connection restriction.";
  }
  if (Number.isInteger(state.http) && state.http >= 400) {
    return "MKV trial [HTTP " + state.http + "]: The file server rejected the media request.";
  }
  if (state.network === "html") return "MKV trial [RESPONSE]: The server returned a web page instead of media bytes.";
  const stage = ["media source selection","track metadata","codec selection","remux setup","media source attachment","source buffer creation","fragment append","remux execution","stream completion"].includes(state.stage) ? state.stage : "initialization";
  const safeNames = ["TypeError","NotSupportedError","InvalidStateError","NetworkError","DataError","OperationError","IndexSizeError","SecurityError","AbortError","RangeError","Error"];
  const name = safeNames.includes(error?.name) ? error.name : "MediaError";
  const http = Number.isInteger(state.http) ? " · HTTP " + state.http : "";
  const range = state.range === "206-exposed" ? " · byte range visible" : state.range === "206-hidden" ? " · Content-Range unavailable" : state.range === "200" ? " · full response (no 206)" : "";
  return "MKV trial [" + stage + "]: " + name + http + range + ".";
}

export function startMkvRemux(video, media, { onStatus=()=>{}, onError=()=>{}, onTrack=()=>{}, onDiagnostic=()=>{} } = {}) {
  const controller = new AbortController(), signal = controller.signal;
  let input, conversion, mediaSource, sourceBuffer, objectUrl, disposed = false;
  const state = {stage:"media source selection",network:null,http:null,range:null};
  const report = label => { if (!signal.aborted) onDiagnostic(label); };
  const stage = name => { state.stage=name; report("Stage: "+name); };
  const oldDisableRemote = video.disableRemotePlayback;
  const oldDisableRemoteAttribute = video.hasAttribute("disableremoteplayback");
  async function trackedFetch(resource, options) {
    try {
      const response = await fetch(resource,options);
      if (signal.aborted) return response;
      state.http = response.status;
      state.range = response.status===206
        ? (response.headers.has("content-range") ? "206-exposed" : "206-hidden")
        : response.status===200 ? "200" : null;
      state.network = /text\/html/i.test(response.headers.get("content-type") || "") ? "html" : null;
      report("Media HTTP "+response.status+(state.range ? " ("+state.range+")":""));
      // Avoid parsing login/error pages as MKV. No retries that bypass access.
      if (state.network==="html") {
        void response.body?.cancel().catch(()=>{});
        throw new TrialError("MKV trial [HTTP "+response.status+"]: the file server returned a web page instead of a media file.");
      }
      return response;
    } catch (error) {
      if (!signal.aborted && !options?.signal?.aborted && error?.name!=="MkvTrialError") {
        state.network="request-failed";
        report("Browser media fetch failed (CORS/network possible).");
      }
      throw error;
    }
  }
  const seek = () => {
    const pos = nearestBufferedTime(video.buffered, video.currentTime);
    if (pos !== null && Math.abs(pos-video.currentTime) > 0.05) {
      video.currentTime = pos;
      onStatus("MKV trial: seeking is limited to the buffered portion.");
    }
  };
  video.addEventListener("seeking", seek);

  function stop() {
    if (disposed) return;
    disposed = true;
    controller.abort();
    video.removeEventListener("seeking",seek);
    if (input) input.dispose();
    if (conversion) void conversion.cancel().catch(()=>{});
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    video.disableRemotePlayback = oldDisableRemote;
    if (!oldDisableRemoteAttribute) video.removeAttribute("disableremoteplayback");
  }

  async function trimBuffer() {
    if (!sourceBuffer || sourceBuffer.updating || !sourceBuffer.buffered.length) return;
    const cutoff = video.currentTime - KEEP_BEHIND;
    if (cutoff > sourceBuffer.buffered.start(0)+5) {
      await updateBuffer(sourceBuffer, () => sourceBuffer.remove(0,cutoff),signal);
    }
  }

  const task = (async () => {
    try {
      const ctor = selectMediaSource();
      if (!ctor) throw new TrialError("MKV trial: this browser does not offer Media Source playback.");
      report("Engine: "+(ctor===globalThis.ManagedMediaSource ? "ManagedMediaSource" : "MediaSource"));
      onStatus("MKV trial: checking container and codecs…");
      stage("track metadata");
      const source = typeof media === "string"
        ? new UrlSource(media,{maxCacheSize:CACHE_BYTES,parallelism:1,
          requestInit:{...MKV_REQUEST_INIT},
          fetchFn:trackedFetch,
          getRetryDelay: attempts=>attempts<2 ? 0.4 : null,
          handleUnhandledError:()=>{}})
        : new BlobSource(media);
      input = new Input({source,formats:[MATROSKA]});
      const writable = new WritableStream({
        async write(bytes) {
          if (signal.aborted) throw abortError();
          // Pause remuxing when the playback buffer is ahead of the playhead.
          // Backpressure propagates to the source via AppendOnlyStreamTarget.
          while (sourceBuffer.buffered.length &&
            sourceBuffer.buffered.end(sourceBuffer.buffered.length-1)-video.currentTime>BUFFER_AHEAD) {
            await trimBuffer();
            await sleep(200,signal);
          }
          await trimBuffer();
          state.stage="fragment append";
          await updateBuffer(sourceBuffer,()=>sourceBuffer.appendBuffer(bytes),signal);
        }
      },{highWaterMark:1});
      const prepared = await prepareMkvCopy(input, mime=>ctor.isTypeSupported(mime),writable,stage);
      conversion = prepared.conversion;
      if (signal.aborted) { await conversion.cancel(); throw abortError(); }
      onTrack({videoCodec:prepared.videoCodec,audioCodec:prepared.audioCodec,audioTrackNumber:prepared.audioTrackNumber});
      onStatus("MKV trial: preparing video fragments…");
      // Required for ManagedMediaSource where no alternative AirPlay URL exists.
      stage("media source attachment");
      video.setAttribute("disableremoteplayback","");
      video.disableRemotePlayback = true;
      mediaSource = new ctor();
      const opened = waitEvent(mediaSource,"sourceopen",signal,["sourceclose"]);
      objectUrl = URL.createObjectURL(mediaSource);
      video.src = objectUrl;
      video.load();
      await opened;
      stage("source buffer creation");
      sourceBuffer = mediaSource.addSourceBuffer(prepared.mime);
      stage("remux execution");
      await conversion.execute();
      stage("stream completion");
      if (!signal.aborted && mediaSource.readyState === "open") mediaSource.endOfStream();
    } catch (error) {
      if (signal.aborted) return;
      // Do not show raw network URLs, credentials, or stack traces to viewers.
      const message = mkvFailureMessage(error,state);
      stop();
      onError(message);
    }
  })();
  return { stop, task };
}
