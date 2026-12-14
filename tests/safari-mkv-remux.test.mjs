import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Input, MATROSKA, BlobSource } from "mediabunny";
import { selectMediaSource, mp4Mime, prepareMkvCopy, nearestBufferedTime, mkvFailureMessage, MKV_REQUEST_INIT } from "../lib/safari-mkv-remux.mjs";

test("ManagedMediaSource wins when available", () => {
  class MSE { static isTypeSupported() { return true; } }
  class MMS extends MSE {}
  assert.equal(selectMediaSource({ManagedMediaSource:MMS,MediaSource:MSE}),MMS);
  assert.equal(selectMediaSource({MediaSource:MSE}),MSE);
  assert.equal(selectMediaSource({}),null);
});
test("mime accepts valid codec identifiers only", () => {
  assert.equal(mp4Mime("avc1.640028","mp4a.40.2"),'video/mp4; codecs="avc1.640028, mp4a.40.2"');
  assert.equal(mp4Mime("avc1.640028"),'video/mp4; codecs="avc1.640028"');
  assert.equal(mp4Mime("avc1;","mp4a.40.2"),null);
  assert.equal(mp4Mime("avc1","invalid codec"),null);
});
test("seeking outside buffered regions clamps to nearest available time", () => {
  const ranges={length:2,start:i=>[5,20][i],end:i=>[10,30][i]};
  assert.equal(nearestBufferedTime(ranges,7),7);
  assert.equal(nearestBufferedTime(ranges,0),5);
  assert.equal(nearestBufferedTime(ranges,19),20);
  assert.equal(nearestBufferedTime(ranges,60),29.85);
  assert.equal(nearestBufferedTime({length:0},5),null);
});
const ffmpeg = spawnSync("ffmpeg",["-version"],{stdio:"ignore"}).status===0;
const ffprobe = spawnSync("ffprobe",["-version"],{stdio:"ignore"}).status===0;
test("generated H.264/AAC MKV remuxes with both tracks and unchanged codec identifiers", {skip:!ffmpeg || !ffprobe}, async () => {
  const dir=await mkdtemp(join(tmpdir(),"ymc-remux-test-"));
  let input;
  try {
    const file=join(dir,"source.mkv"), result=join(dir,"result.mp4");
    const gen=spawnSync("ffmpeg",["-v","error","-y","-f","lavfi","-i","testsrc2=size=320x180:rate=25","-f","lavfi","-i","sine=frequency=440:sample_rate=48000","-t","3","-c:v","libx264","-preset","ultrafast","-g","25","-c:a","aac",file],{encoding:"utf8"});
    assert.equal(gen.status,0,gen.stderr);
    const data=await readFile(file);
    const makeInput=()=>new Input({source:new BlobSource(new Blob([data])),formats:[MATROSKA]});
    input=makeInput();
    const chunks=[];
    const prepared=await prepareMkvCopy(input,m=>m.includes("avc1")&&m.includes("mp4a"),new WritableStream({write:b=>chunks.push(Buffer.from(b))}));
    assert.match(prepared.videoCodec,/^avc1/);
    assert.match(prepared.audioCodec,/^mp4a/);
    await prepared.conversion.execute();
    const output=Buffer.concat(chunks);
    assert.ok(output.includes(Buffer.from("moof")));
    assert.ok(output.includes(Buffer.from("mdat")));
    await writeFile(result,output);
    const probe=spawnSync("ffprobe",["-v","error","-show_streams","-of","json",result],{encoding:"utf8"});
    assert.equal(probe.status,0,probe.stderr);
    assert.deepEqual(JSON.parse(probe.stdout).streams.map(s=>s.codec_name),["h264","aac"]);
    input.dispose();
    input=makeInput();
    await assert.rejects(prepareMkvCopy(input,()=>false,new WritableStream()),/original video\/audio codecs/);
  } finally {input?.dispose();await rm(dir,{recursive:true,force:true});}
});

 test("diagnostics distinguish network, range and attachment failures without exposing credentials", () => {
 const err = new TypeError("https://private.example/token=SECRET");
 assert.match(mkvFailureMessage(err,{network:"request-failed"}),/NETWORK/);
 assert.match(mkvFailureMessage(err,{http:403}),/HTTP 403/);
 assert.match(mkvFailureMessage(err,{stage:"track metadata",http:206,range:"206-hidden"}),/Content-Range unavailable/);
 assert.match(mkvFailureMessage(err,{stage:"media source attachment",http:206}),/media source attachment/);
 assert.doesNotMatch(mkvFailureMessage(err,{stage:"fragment append"}),/SECRET|private.example/);
});

test("MKV requests use the browser's own referrer policy, without third-party credentials", () => {
  assert.deepEqual(MKV_REQUEST_INIT,{credentials:"omit",referrerPolicy:"strict-origin-when-cross-origin"});
  assert.equal("referrer" in MKV_REQUEST_INIT,false);
  assert.equal("headers" in MKV_REQUEST_INIT,false);
});
