import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';

const DEVICE_COOKIE = 'ymcinema_device';
const GUEST_ROUTES = ['/welcome', '/login', '/activate', '/reset-password', '/auth/confirm'];
const ACCOUNT_ROUTES = ['/account', '/api/ym-auth/'];
const privateMode = () => process.env.YM_PRIVATE_ACCESS_ENABLED === 'true';
function matches(path, base) { return path === base || path.startsWith(`${base}/`); }
function isGuestPath(path) { return GUEST_ROUTES.some(base => matches(path, base)); }
function isAccountPath(path) { return ACCOUNT_ROUTES.some(base => base.endsWith('/') ? path.startsWith(base) : matches(path, base)); }
function noCache(response) {
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}
function redirectWithCookies(url, cookiesFromResponse) {
  const reply = NextResponse.redirect(url);
  cookiesFromResponse.cookies.getAll().forEach(cookie => reply.cookies.set(cookie));
  return noCache(reply);
}
function reject(request, response, code, reason, nextPath) {
  if (request.nextUrl.pathname.startsWith('/api/')) {
    const reply = NextResponse.json({ error: reason }, { status: code });
    // Even a denied API request must preserve refreshed Supabase cookies.
    response.cookies.getAll().forEach(cookie => reply.cookies.set(cookie));
    return noCache(reply);
  }
  const url = new URL(nextPath, request.url);
  if (nextPath === '/welcome') {
    const back = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    if (back.startsWith('/') && !back.startsWith('//')) url.searchParams.set('next', back);
  }
  return redirectWithCookies(url, response);
}
async function sha256(value) {
  const raw = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', raw);
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
}

export async function middleware(request) {
  const path = request.nextUrl.pathname;
  let response = NextResponse.next({ request });
  if (request.method === 'OPTIONS') return response;
  const publicPath = isGuestPath(path) || isAccountPath(path);

  // All refresh responses must retain the Supabase session cookies.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(updates, headers) {
        updates.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        updates.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        for (const key of ['cache-control', 'expires', 'pragma']) {
          const value = headers?.get?.(key) || headers?.[key];
          if (value) response.headers.set(key, value);
        }
      },
    } }
  );
  // While testing, existing public website routes stay unchanged.
  if (!privateMode() && !publicPath && path !== '/admin' && !path.startsWith('/api/ym-admin/')) {
    return response;
  }
  let user = null;
  try { ({ data: { user } } = await supabase.auth.getUser()); }
  catch { if (privateMode() && !publicPath) return noCache(NextResponse.json({error:'Authentication temporarily unavailable'}, {status:503})); }
  if (!privateMode() || publicPath) return response;
  if (!user) return reject(request, response, 401, 'Sign in required', '/welcome');

  try {
    if (!process.env.SUPABASE_SECRET_KEY) throw new Error('Missing server configuration');
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data: membership, error: membershipError } = await admin.from('ymcinema_memberships')
      .select('role,status,expires_at').eq('user_id', user.id).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership || membership.status !== 'active' ||
        (membership.expires_at && Date.parse(membership.expires_at) <= Date.now())) {
      return reject(request, response, 403, 'Membership not active', '/account');
    }
    const token = request.cookies.get(DEVICE_COOKIE)?.value || '';
    if (!/^[a-f0-9]{64}$/.test(token)) return reject(request, response, 403, 'Device registration required', '/account');
    const hash = await sha256(token);
    const { data: device, error: deviceError } = await admin.from('ymcinema_devices')
      .select('id').eq('user_id', user.id).eq('device_token_hash', hash).is('revoked_at', null).is('released_at', null).maybeSingle();
    if (deviceError) throw deviceError;
    if (!device) return reject(request, response, 403, 'Device not authorized', '/account');
    return noCache(response);
  } catch {
    // Fail closed: never reveal protected pages/stream URLs when the database is down.
    return noCache(NextResponse.json({error:'Private access temporarily unavailable'}, {status:503}));
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|robots.txt|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf)).*)'],
};
