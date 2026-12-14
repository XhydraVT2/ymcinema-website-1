// Opt-in browser experiment: copy compressed MKV packets into fragmented MP4.
// No video transcoding, server-side media proxy or provider URL logging.
import { Input, MATROSKA, UrlSource, BlobSource, Output, Mp4OutputFormat, AppendOnlyStreamTarget, Conversion } from "mediabunny";

export const MKV_STARTUP_MS = 35000;
const KEEP_BEHIND = 25;
const BUFFER_AHEAD = 30;
const CACHE_BYTES = 16 * 1024 * 1024;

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

export async function prepareMkvCopy(input, supports, writable) {
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) throw new TrialError("MKV trial: no video track was found.");
  const videoCodec = await videoTrack.getCodecParameterString();
  const audioTracks = await input.getAudioTracks();
  const primaryAudio = await input.getPrimaryAudioTrack();
  const ordered = [...(primaryAudio ? [primaryAudio] : []), ...audioTracks.filter(t => t.id !== primaryAudio?.id)];
  let audioTrack = null, mime = null, audioCodec = null;
  if (ordered.length) {
    for (const track of ordered) {
      const codec = await track.getCodecParameterString();
      if (!codec) continue;
      const candidate = mp4Mime(videoCodec, codec);
      if (candidate && supports(candidate)) {
        audioTrack = track; mime = candidate; audioCodec = codec; break;
      }
    }
    if (!audioTrack) throw new TrialError("MKV trial: Safari cannot play this video's original video/audio codecs together.");
  } else {
    mime = mp4Mime(videoCodec, null);
    if (!mime || !supports(mime)) throw new TrialError("MKV trial: Safari does not support the video codec.");
  }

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

export function startMkvRemux(video, media, { onStatus=()=>{}, onError=()=>{}, onTrack=()=>{} } = {}) {
  const controller = new AbortController(), signal = controller.signal;
  let input, conversion, mediaSource, sourceBuffer, objectUrl, disposed = false;
  const oldDisableRemote = video.disableRemotePlayback;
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
      onStatus("MKV trial: checking container and codecs…");
      const source = typeof media === "string"
        ? new UrlSource(media,{maxCacheSize:CACHE_BYTES,parallelism:1,
          requestInit:{credentials:"omit",referrerPolicy:"no-referrer"},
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
          await updateBuffer(sourceBuffer,()=>sourceBuffer.appendBuffer(bytes),signal);
        }
      },{highWaterMark:1});
      const prepared = await prepareMkvCopy(input, mime=>ctor.isTypeSupported(mime),writable);
      conversion = prepared.conversion;
      if (signal.aborted) { await conversion.cancel(); throw abortError(); }
      onTrack({videoCodec:prepared.videoCodec,audioCodec:prepared.audioCodec,audioTrackNumber:prepared.audioTrackNumber});
      onStatus("MKV trial: preparing video fragments…");
      // Required for ManagedMediaSource where no alternative AirPlay URL exists.
      video.disableRemotePlayback = true;
      mediaSource = new ctor();
      const opened = waitEvent(mediaSource,"sourceopen",signal,["sourceclose"]);
      objectUrl = URL.createObjectURL(mediaSource);
      video.src = objectUrl;
      video.load();
      await opened;
      sourceBuffer = mediaSource.addSourceBuffer(prepared.mime);
      await conversion.execute();
      if (!signal.aborted && mediaSource.readyState === "open") mediaSource.endOfStream();
    } catch (error) {
      if (signal.aborted) return;
      // Do not show raw network URLs, credentials, or stack traces to viewers.
      const message = error?.name === "MkvTrialError" ? error.message :
        error?.name === "QuotaExceededError" ? "MKV trial: Safari's media buffer ran out of memory." :
        "MKV trial: the file could not be read or remuxed. Check browser access (CORS/byte ranges), container and codecs.";
      stop();
      onError(message);
    }
  })();
  return { stop, task };
}
