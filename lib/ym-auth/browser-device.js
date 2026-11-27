'use client';

// Registration is checked on the server after Supabase authenticates the
// password, but before the app treats the browser as successfully signed in.
// Keep this storage key aligned with YmDeviceManager.js.
const deviceKey = (userId) => `ymcinema-device-${userId}`;

function createToken() {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('This browser cannot securely register a device. Please use a current browser.');
  }
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function registerYmBrowserAtSignIn(userId) {
  if (!userId) throw new Error('Unable to identify this account. Please sign in again.');
  const key = deviceKey(userId);
  let token = localStorage.getItem(key);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    token = createToken();
    localStorage.setItem(key, token);
  }

  const platform = navigator.userAgentData?.platform || navigator.platform || 'Web';
  let response;
  try {
    response = await fetch('/api/ym-auth/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ token, name: `${platform} browser` }),
    });
  } catch {
    throw new Error('Unable to verify this device right now. Please try again.');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) {
    const reason = String(data.error || 'Device verification failed');
    const error = new Error(reason);
    error.deviceLimit = /device limit reached/i.test(reason);
    error.revokedDevice = /device registration revoked/i.test(reason);
    throw error;
  }
  return data;
}

export function ymDeviceDenialMessage(error) {
  if (error?.deviceLimit) {
    return 'Sorry, this account has reached its registered-device limit. Ask the YMCINEMA administrator to remove an existing device before signing in here.';
  }
  if (error?.revokedDevice) {
    return 'This device was previously revoked. Ask the YMCINEMA administrator to open Devices → Previously revoked devices and select Restore. If no free slot is available, another device must be revoked first.';
  }
  if (/membership is inactive|sign in with an active membership/i.test(String(error?.message || ''))) {
    return 'Sorry, this account does not currently have active access. Contact the YMCINEMA administrator.';
  }
  return 'We could not verify this browser, so sign-in was not completed. Please try again or contact the administrator.';
}
