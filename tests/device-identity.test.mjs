import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDeviceToken, readDeviceToken, rememberDeviceToken } from '../lib/ym-auth/device-identity.mjs';

const known = 'a'.repeat(64), fresh = 'b'.repeat(64);
test('owned cookie survives localStorage loss or a mismatched generated token', async () => {
  assert.equal(await resolveDeviceToken(known, fresh, async t => t === known ? {id:'existing'} : null), known);
});
test('revoked cookie retains its identity so the SQL registration can deny it', async () => {
  assert.equal(await resolveDeviceToken(known, fresh, async () => ({revoked_at:'now'})), known);
});
test('cookie for another account is ignored; existing local identity survives', async () => {
  assert.equal(await resolveDeviceToken(known, fresh, async () => null), fresh);
});
test('invalid tokens cannot be registered', async () => {
  assert.equal(await resolveDeviceToken('bad', 'bad', async () => { throw new Error('unexpected lookup'); }), null);
});
test('storage-disabled browser does not crash', () => {
  const denied = { getItem() {throw Error('denied')}, setItem() {throw Error('denied')} };
  assert.equal(readDeviceToken(denied, 'key'), null);
  assert.doesNotThrow(()=>rememberDeviceToken(denied, 'key', known));
});
