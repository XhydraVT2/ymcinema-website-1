export const VIEWER_PROFILE_KEY = 'ymcinema-viewer-profile-v1';
export const PROFILE_LIMIT = 10;
export const PROFILE_AVATARS = ['rose', 'ocean', 'gold', 'mint', 'violet', 'sunset'];
export function profileFields(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const avatar = body?.avatar;
  if (!name || [...name].length > 30 || /[\u0000-\u001f\u007f]/.test(name) || !PROFILE_AVATARS.includes(avatar)) return null;
  return { name, avatar };
}
export function validProfileId(id) {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
export function restoreViewerProfile(saved, userId, profiles) {
  if (!saved || saved.userId !== userId) return null;
  return profiles.find(p => p.id === saved.profileId) || null;
}
export function profileGateRoute(path) {
  return !['/welcome','/login','/activate','/reset-password','/auth','/account','/admin'].some(p => path === p || path.startsWith(p + '/'));
}
