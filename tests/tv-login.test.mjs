import test from 'node:test';
import assert from 'node:assert/strict';
import { isTvActivationLogin } from '../lib/ym-auth/tv-login.mjs';
import { readFileSync } from 'node:fs';
test('QR and manual TV activation skip browser registration', () => {
  for (const path of ['/account/tv','/account/tv?code=ABCDEF123456','/account/tv?code='])
    assert.equal(isTvActivationLogin(path),true,path);
});
test('ordinary login and lookalike or external routes never skip registration', () => {
  for (const path of [null,'','/','/account','/watch/movie/12','/account/tv/other','/account/tv-extra','//account/tv','https://example.com/account/tv','/account/tv#foo','/account/tv/../watch','/account/tv?code=abc\\foo','/account/tv?code=abc\nfoo'])
    assert.equal(isTvActivationLogin(path),false,String(path));
});
test('regular registration and server device enforcement remain in place', () => {
  const login = readFileSync(new URL('../components/YmLoginForm.js',import.meta.url),'utf8');
  assert.match(login,/if \(!activationOnly\) await registerYmBrowserAtSignIn\(data.user.id\)/);
  const middleware = readFileSync(new URL('../middleware.js',import.meta.url),'utf8');
  assert.match(middleware,/Device registration required/);
  assert.match(middleware,/Device not authorized/);
  const approval = readFileSync(new URL('../app/api/ym-auth/tv/[action]/route.js',import.meta.url),'utf8');
  assert.match(approval,/activeMembership\(ctx.membership\)/);
  assert.match(approval,/'ym_tv_approve'/);
});
