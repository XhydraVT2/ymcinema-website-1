// Resolve browser identity using existing credentials, never the device name or IP.
export const validDeviceToken = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);

export async function resolveDeviceToken(cookieToken, suppliedToken, findOwnedDevice) {
  // An account-owned cookie survives localStorage loss. If it is revoked, keep
  // using its identity so the database cannot be bypassed by a new local token.
  if (validDeviceToken(cookieToken) && await findOwnedDevice(cookieToken)) return cookieToken;
  return validDeviceToken(suppliedToken) ? suppliedToken : null;
}

export function readDeviceToken(storage, key) {
  try {
    const token = storage.getItem(key);
    return validDeviceToken(token) ? token : null;
  } catch { return null; }
}

export function rememberDeviceToken(storage, key, token) {
  if (!validDeviceToken(token)) return;
  try { storage.setItem(key, token); } catch {}
}
