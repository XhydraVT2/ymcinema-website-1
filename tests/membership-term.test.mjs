import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCESS_PLANS, addPanamaMonth, invitationExpiry, normalizeAdminName, accessLabel, isMemberId } from '../lib/ym-auth/membership-term.mjs';
test('trial lasts exactly 48 hours, regardless of calendar boundary',()=>{
  const now=Date.parse('2026-12-10T22:58:00Z');
  assert.equal(invitationExpiry('trial',now),'2026-12-12T22:58:00.000Z');
  assert.equal(invitationExpiry('unlimited',now),null);
  assert.throws(()=>invitationExpiry('bogus',now));
});
test('one paid month follows Panama date and clamps month-end',()=>{
  assert.equal(addPanamaMonth('2026-12-10T22:58:00Z').toISOString(),'2027-01-10T22:58:00.000Z');
  assert.equal(addPanamaMonth('2027-01-31T23:00:00Z').toISOString(),'2027-02-28T23:00:00.000Z');
  assert.equal(addPanamaMonth('2028-01-31T23:00:00Z').toISOString(),'2028-02-29T23:00:00.000Z');
  // At 02:00 UTC on Feb 1 it is still January 31 in Panama.
  assert.equal(addPanamaMonth('2027-02-01T02:00:00Z').toISOString(),'2027-03-01T02:00:00.000Z');
  assert.equal(invitationExpiry('monthly',Date.parse('2026-12-10T22:58:00Z')),'2027-01-10T22:58:00.000Z');
});
test('legacy members preserve indefinite or already-timed access',()=>{
  assert.deepEqual(accessLabel({role:'member',status:'active',expires_at:null},0),{plan:'No expiry',state:'Active',tone:'active'});
  assert.equal(accessLabel({role:'member',status:'active',expires_at:'2026-12-11T00:00Z'},0).plan,'Timed access');
});
test('expiry is exact, suspension takes precedence and admin is protected in UI',()=>{
  const m={role:'member',status:'active',access_plan:'trial',expires_at:'2026-12-12T00:00:00Z'};
  const at=Date.parse(m.expires_at);
  assert.equal(accessLabel(m,at-1).state,'Active');
  assert.equal(accessLabel(m,at).state,'Expired');
  assert.equal(accessLabel({...m,status:'suspended'},at-1).state,'Suspended');
  assert.equal(accessLabel({...m,role:'admin'},at).state,'Unlimited');
});
test('names are optional, bounded, trimmed and reject arbitrary types and controls',()=>{
  assert.equal(normalizeAdminName('  Yash Manik  '),'Yash Manik');
  assert.equal(normalizeAdminName('   '),null);
  assert.equal(normalizeAdminName(undefined),null);
  assert.equal(normalizeAdminName('a'.repeat(81)),undefined);
  assert.equal(normalizeAdminName('a\nb'),undefined);
  assert.equal(normalizeAdminName({}),undefined);
  assert.ok(isMemberId('00000000-0000-4000-8000-000000000001'));
  assert.equal(isMemberId('bad'),false);
  assert.deepEqual(ACCESS_PLANS,['trial','monthly','unlimited']);
});
