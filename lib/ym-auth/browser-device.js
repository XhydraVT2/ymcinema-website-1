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

// User-friendly label for admin device history. No hardware fingerprinting.
export function ymBrowserDeviceName() {
  if (typeof navigator === 'undefined') return 'Web browser';
  const ua = navigator.userAgent || '';
  const os = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad'
    : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows'
    : /Macintosh|Mac OS X/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Device';
  const browser = /OPR\/|Opera/i.test(ua) ? 'Opera' : /Edg\//i.test(ua) ? 'Edge'
    : /Firefox\//i.test(ua) ? 'Firefox' : /CriOS\/|Chrome\//i.test(ua) ? 'Chrome'
    : /Safari\//i.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${browser}`;
}

export async function registerYmBrowserAtSignIn(userId) {
  if (!userId) throw new Error('Unable to identify this account. Please sign in again.');
  const key = deviceKey(userId);
  let token = localStorage.getItem(key);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    token = createToken();
    localStorage.setItem(key, token);
  }

  const deviceName = ymBrowserDeviceName();
  let response;
  try {
    response = await fetch('/api/ym-auth/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ token, name: deviceName }),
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
    return 'Sorry, all device slots for this account are in use. Sign out of another device to free a slot, or contact the YMCINEMA administrator for help.';
  }
  if (error?.revokedDevice) {
    return 'This device was previously revoked. Ask the YMCINEMA administrator to open Devices → Blocked by administrator and select Unblock. Once unblocked, you may sign in when a slot is free.';
  }
  if (/membership is inactive|sign in with an active membership/i.test(String(error?.message || ''))) {
    return 'Sorry, this account does not currently have active access. Contact the YMCINEMA administrator.';
  }
  return 'We could not verify this browser, so sign-in was not completed. Please try again or contact the administrator.';
}
