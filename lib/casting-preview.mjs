// The experimental controls are available only to an active authenticated
// administrator on the normal site. Fail closed; no extra env setup needed.
export function castingPreviewEnabled(env, identity, now = Date.now()) {
  const membership = identity?.membership;
  return env.YM_CAST_ADMIN_TEST !== "false" &&
    Boolean(identity?.user?.id && membership?.user_id === identity.user.id &&
      membership.role === "admin" && membership.status === "active" &&
      (!membership.expires_at || Date.parse(membership.expires_at) > now));
}

export function castMediaType(source) {
  try {
    const url = new URL(source?.url);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const format = String(source.format || "").toUpperCase();
    if (format === "HLS" || /\.m3u8$/i.test(url.pathname)) return "application/x-mpegURL";
    if (format === "MP4" || /\.mp4$/i.test(url.pathname)) return "video/mp4";
  } catch {}
  return null;
}
