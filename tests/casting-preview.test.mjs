import test from "node:test";
import assert from "node:assert/strict";
import { castingPreviewEnabled, castMediaType } from "../lib/casting-preview.mjs";
test("casting is opt-in, never enabled in Vercel production", () => {
  assert.equal(castingPreviewEnabled({}), false);
  assert.equal(castingPreviewEnabled({VERCEL_ENV:"preview",YM_CAST_PREVIEW:"true"}), true);
  assert.equal(castingPreviewEnabled({VERCEL_ENV:"production",YM_CAST_PREVIEW:"true",NODE_ENV:"development"}), false);
  assert.equal(castingPreviewEnabled({VERCEL_ENV:"preview"}), false);
});
test("only supported HTTPS direct media can be cast", () => {
  assert.equal(castMediaType({url:"https://example.test/master.m3u8?token=demo"}), "application/x-mpegURL");
  assert.equal(castMediaType({url:"https://example.test/movie.mp4"}), "video/mp4");
  assert.equal(castMediaType({url:"https://example.test/file.mkv"}), null);
  assert.equal(castMediaType({url:"blob:https://example.test/xyz",format:"HLS"}), null);
  assert.equal(castMediaType({url:"http://example.test/movie.mp4"}), null);
});
