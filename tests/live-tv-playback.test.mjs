import test from "node:test";
import assert from "node:assert/strict";
import { prefersNativeHls, playbackMode, playbackDiagnostic } from "../lib/live-tv-playback.mjs";

test("desktop Chromium and Opera prefer HLS.js even when native is advertised", () => {
  const desktop = { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 OPR/130.0", platform: "Win32" };
  assert.equal(prefersNativeHls(desktop), false);
  assert.equal(playbackMode({nativePreferred: false, nativeSupported: true, hlsSupported: true}), "hls.js");
});
test("iPhone, iPad desktop mode, and Mac Safari prefer native HLS", () => {
  for (const browser of [
    {userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit CriOS Safari"},
    {userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit Safari", platform:"MacIntel", maxTouchPoints:5},
    {userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit Version/18.0 Safari/605.1"},
  ]) assert.equal(prefersNativeHls(browser), true);
  assert.equal(prefersNativeHls({userAgent:"Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit Chrome/140 Safari/537.36"}), false);
  assert.equal(playbackMode({nativePreferred: true, nativeSupported: true, hlsSupported: true}), "native");
});
test("native-only and unsupported browser decisions remain safe", () => {
  assert.equal(playbackMode({nativePreferred:false,nativeSupported:true,hlsSupported:false}),"native");
  assert.equal(playbackMode({nativePreferred:true,nativeSupported:false,hlsSupported:true}),"hls.js");
  assert.equal(playbackMode({nativePreferred:false,nativeSupported:false,hlsSupported:false}),"unsupported");
});
test("diagnostics report failure codes without tokenized URLs", () => {
  assert.equal(playbackDiagnostic("hls.js","networkError","manifestLoadError",403),"hls.js / networkError / manifestLoadError / HTTP 403");
  assert.equal(playbackDiagnostic("hls.js","https://example.invalid/private?token=secret","fragLoadError",0),"hls.js / fragLoadError / HTTP 0");
});
