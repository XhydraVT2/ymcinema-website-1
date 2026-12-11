import test from "node:test";
import assert from "node:assert/strict";
import { castingPreviewEnabled, castMediaType } from "../lib/casting-preview.mjs";
test("production experiment is restricted to the current active admin", () => {
  const admin = { user:{id:"admin-id"}, membership:{user_id:"admin-id", role:"admin",status:"active",expires_at:null} };
  const env = {VERCEL_ENV:"production"};
  assert.equal(castingPreviewEnabled(env,admin),true);
  assert.equal(castingPreviewEnabled(env,null),false);
  assert.equal(castingPreviewEnabled({YM_CAST_ADMIN_TEST:"false"},admin),false);
  for (const change of [{role:"member"},{status:"suspended"},{user_id:"other"},{expires_at:"2000-01-01"},{expires_at:"invalid"}]) {
    assert.equal(castingPreviewEnabled(env,{...admin,membership:{...admin.membership,...change}}),false);
  }
  assert.equal(castingPreviewEnabled({VERCEL_ENV:"preview",YM_CAST_PREVIEW:"true"},null),false);
});
test("only supported HTTPS direct media can be cast", () => {
  assert.equal(castMediaType({url:"https://example.test/master.m3u8?token=demo"}), "application/x-mpegURL");
  assert.equal(castMediaType({url:"https://example.test/movie.mp4"}), "video/mp4");
  assert.equal(castMediaType({url:"https://example.test/file.mkv"}), null);
  assert.equal(castMediaType({url:"blob:https://example.test/xyz",format:"HLS"}), null);
  assert.equal(castMediaType({url:"http://example.test/movie.mp4"}), null);
});
