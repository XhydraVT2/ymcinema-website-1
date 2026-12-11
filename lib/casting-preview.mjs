// Only opt in on a non-production deployment. Never change normal playback.
export function castingPreviewEnabled(env) {
  return env.YM_CAST_PREVIEW === "true" && env.VERCEL_ENV !== "production" &&
    (env.VERCEL_ENV === "preview" || env.NODE_ENV === "development");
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
