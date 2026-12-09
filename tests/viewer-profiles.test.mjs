import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFields, validProfileId, restoreViewerProfile, profileGateRoute, PROFILE_LIMIT } from '../lib/ym-auth/viewer-profiles.mjs';
test('profile input validates names and avatar allowlist', () => {
  assert.deepEqual(profileFields({name:'  Yash  ',avatar:'rose'}), {name:'Yash',avatar:'rose'});
  for(const bad of [{name:' ',avatar:'rose'},{name:'x'.repeat(31),avatar:'ocean'},{name:'Yash',avatar:'bad'},{name:'Yo\nname',avatar:'mint'},null]) assert.equal(profileFields(bad),null);
});
test('profile selection cannot carry over from another account or deleted profile', () => {
  const list=[{id:'a',name:'Yash'}], saved={userId:'user-a',profileId:'a'};
  assert.deepEqual(restoreViewerProfile(saved,'user-a',list),list[0]);
  assert.equal(restoreViewerProfile(saved,'user-b',list),null);
  assert.equal(restoreViewerProfile(saved,'user-a',[]),null);
});
test('login, recovery and admin/account routes remain exempt from profile selection', () => {
  for(const path of ['/welcome','/login','/activate','/reset-password','/auth/confirm','/account','/admin']) assert.equal(profileGateRoute(path),false);
  for(const path of ['/','/movie/1','/series','/live-tv','/apple-streams/movie/1','/accounting']) assert.equal(profileGateRoute(path),true);
});
test('profile IDs and separate cap are validated',()=>{
  assert.ok(validProfileId('00000000-0000-0000-0000-000000000001'));
  assert.equal(validProfileId('abc'),false);assert.equal(PROFILE_LIMIT,10);
});
