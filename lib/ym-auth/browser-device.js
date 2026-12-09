'use client';

import { readDeviceToken, rememberDeviceToken, validDeviceToken } from './device-identity.mjs';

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

async function registerBrowser(userId) {
  if (!userId) throw new Error('Unable to identify this account. Please sign in again.');
  const key = deviceKey(userId);
  // Some Safari/private configurations deny localStorage. The authenticated
  // server cookie can still recover the existing browser registration.
  let storage;
  try { storage = window.localStorage; } catch {}
  let token = readDeviceToken(storage, key);
  if (!token) {
    token = createToken();
    rememberDeviceToken(storage, key, token);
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
  // Synchronize the browser with the existing account-owned device cookie.
  if (validDeviceToken(data.device_token)) rememberDeviceToken(storage, key, data.device_token);
  return data;
}

// Coalesce repeated attempts within this tab and serialize same-account
// registration across tabs when the browser supports Web Locks.
const registrations = new Map();
export function registerYmBrowserAtSignIn(userId) {
  if (registrations.has(userId)) return registrations.get(userId);
  const task = (async () => {
    if (userId && typeof navigator !== 'undefined' && navigator.locks?.request) {
      return navigator.locks.request(deviceKey(userId), () => registerBrowser(userId));
    }
    return registerBrowser(userId);
  })();
  registrations.set(userId, task);
  task.finally(() => { if (registrations.get(userId) === task) registrations.delete(userId); }).catch(() => {});
  return task;
}

export function ymDeviceDenialMessage(error) {
  if (error?.deviceLimit) {
    return 'All device slots for this account are in use. Sign out an unused browser to free a slot, then register this browser.';
  }
  if (error?.revokedDevice) {
    return 'This device was previously revoked. Ask the YMCINEMA administrator to open Devices → Blocked by administrator and select Unblock. Once unblocked, you may sign in when a slot is free.';
  }
  if (/membership is inactive|sign in with an active membership/i.test(String(error?.message || ''))) {
    return 'Sorry, this account does not currently have active access. Contact the YMCINEMA administrator.';
  }
  return 'We could not verify this browser, so sign-in was not completed. Please try again or contact the administrator.';
}
