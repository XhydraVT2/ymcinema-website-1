import test from 'node:test';
import assert from 'node:assert/strict';
import {createCode,normalizeCode,validCode,validToken,bearer,tokenHash,activeMembership} from '../lib/ym-auth/tv-token.mjs';
test('QR and manual code use twelve random hexadecimal characters',()=>{
  const a=createCode(), b=createCode();
  assert.ok(validCode(a));assert.notEqual(a,b);
  assert.equal(normalizeCode('12ab-34cd ef56'),'12AB34CDEF56');
  assert.equal(validCode('ABC'),false);
});
test('only a 256-bit bearer secret grants access; QR codes are not bearer tokens',()=>{
  assert.equal(bearer('Bearer '+createCode()),null);
  assert.equal(validToken('a'.repeat(64)),true);
  assert.equal(bearer('Bearer '+'a'.repeat(64)),'a'.repeat(64));
  assert.equal(tokenHash('a'.repeat(64)).length,64);
  assert.notEqual(tokenHash('a'.repeat(64)), 'a'.repeat(64));
});
test('membership status and expiry fail closed',()=>{
  assert.equal(activeMembership({status:'active',expires_at:null}),true);
  assert.equal(activeMembership({status:'active',expires_at:'2001-01-01'}),false);
  assert.equal(activeMembership({status:'suspended'}),false);
  assert.equal(activeMembership({status:'active',expires_at:'invalid'}),false);
});
