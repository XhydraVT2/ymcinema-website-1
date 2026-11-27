import { NextResponse } from 'next/server';
import { createYmServerClient } from '../../../lib/ym-auth/server';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const validTypes = new Set(['invite', 'recovery', 'email', 'signup', 'magiclink']);
  if (!tokenHash || !validTypes.has(type)) {
    return NextResponse.redirect(new URL('/login?error=invalid-link', url.origin));
  }
  const supabase = await createYmServerClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    return NextResponse.redirect(new URL('/login?error=expired-link', url.origin));
  }
  const target = type === 'invite' ? '/activate' : type === 'recovery' ? '/reset-password' : '/account';
  return NextResponse.redirect(new URL(target, url.origin));
}
