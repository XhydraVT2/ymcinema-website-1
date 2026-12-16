import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createYmServerClient } from './server';

export function createYmAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('Missing SUPABASE_SECRET_KEY');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function getYmIdentity({ strict = false } = {}) {
  const server = await createYmServerClient();
  const { data: { user }, error } = await server.auth.getUser();
  // Distinguish an actual missing session from a temporary auth/network error
  // for callers which need an accurate retryable status.
  if (strict && error && (error.name === 'AuthRetryableFetchError' ||
      error.status === 0 || error.status === 429 || Number(error.status) >= 500)) {
    throw new Error('Authentication temporarily unavailable');
  }
  if (error || !user) return { user: null, membership: null, admin: null };
  const admin = createYmAdminClient();
  const { data: membership, error: membershipError } = await admin.from('ymcinema_memberships')
    .select('user_id,role,status,max_devices,max_streams,expires_at')
    .eq('user_id', user.id).maybeSingle();
  if (strict && membershipError) throw new Error("Membership verification temporarily unavailable");
  return { user, membership, admin };
}

export async function getYmAdmin() {
  const ctx = await getYmIdentity();
  const valid = ctx.membership?.role === 'admin' &&
    ctx.membership?.status === 'active' &&
    (!ctx.membership.expires_at || new Date(ctx.membership.expires_at).getTime() > Date.now());
  return valid ? ctx : null;
}
