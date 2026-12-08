// Keep native HLS on Apple devices. Chromium may advertise native playlist
// support even when it cannot decode a particular MPEG-TS stream.
export function prefersNativeHls({ userAgent = "", platform = "", maxTouchPoints = 0 } = {}) {
  if (/iPhone|iPad|iPod/i.test(userAgent) ||
      (platform === "MacIntel" && maxTouchPoints > 1)) return true;
  return /Macintosh/i.test(userAgent) && /Safari/i.test(userAgent) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|Opera|Firefox|FxiOS/i.test(userAgent);
}

export function playbackMode({ nativePreferred, nativeSupported, hlsSupported }) {
  if (nativePreferred && nativeSupported) return "native";
  if (hlsSupported) return "hls.js";
  if (nativeSupported) return "native";
  return "unsupported";
}

// Never copy raw errors, manifest URLs, media URLs or tokens into UI/logs.
export function playbackDiagnostic(mode, type, detail, status) {
  const clean = value => typeof value === "string" && /^[a-zA-Z0-9._-]{1,70}$/.test(value) ? value : "";
  const code = Number.isInteger(status) && status >= 0 && status <= 599 ? "HTTP " + status : "";
  return [mode, clean(type), clean(detail), code].filter(Boolean).join(" / ");
}
