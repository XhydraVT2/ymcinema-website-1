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

export async function getYmIdentity() {
  const server = await createYmServerClient();
  const { data: { user }, error } = await server.auth.getUser();
  if (error || !user) return { user: null, membership: null, admin: null };
  const admin = createYmAdminClient();
  const { data: membership } = await admin.from('ymcinema_memberships')
    .select('user_id,role,status,max_devices,max_streams,expires_at')
    .eq('user_id', user.id).maybeSingle();
  return { user, membership, admin };
}

export async function getYmAdmin() {
  const ctx = await getYmIdentity();
  const valid = ctx.membership?.role === 'admin' &&
    ctx.membership?.status === 'active' &&
    (!ctx.membership.expires_at || new Date(ctx.membership.expires_at).getTime() > Date.now());
  return valid ? ctx : null;
}
