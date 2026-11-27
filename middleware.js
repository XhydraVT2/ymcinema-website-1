import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';

export async function middleware(request) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(updates, headers) {
          updates.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          updates.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          for (const name of ['cache-control', 'expires', 'pragma']) {
            const value = headers?.get?.(name) || headers?.[name];
            if (value) response.headers.set(name, value);
          }
        },
      },
    }
  );
  await supabase.auth.getUser();
  return response;
}

// Test rollout: refresh only auth routes. Do not lock movie pages until verified.
export const config = {
  matcher: ['/login', '/activate', '/account', '/admin/:path*', '/auth/confirm',
    '/reset-password', '/api/ym-auth/:path*', '/api/ym-admin/:path*'],
};
