// Only the exact account-management TV activation page is exempt from
// browser registration. This does not grant access to protected content.
export function isTvActivationLogin(next) {
  return typeof next === 'string' &&
    /^\/account\/tv(?:\?[^#\\\r\n]*)?$/.test(next);
}
