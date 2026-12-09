// Server-side workflow; the caller must supply an authenticated admin context.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const result = (status, body) => ({status, body});
const missingUser = error => error?.status === 404 && error?.code === 'user_not_found';

export async function deleteYmMember(ctx, input) {
  if (!ctx?.user?.id || ctx.membership?.role !== 'admin' || ctx.membership?.status !== 'active' ||
      (ctx.membership.expires_at && Date.parse(ctx.membership.expires_at) <= Date.now()))
    return result(403,{error:'Forbidden'});
  if (!input || typeof input.user_id !== 'string' || !uuid.test(input.user_id) || input.confirm !== 'DELETE')
    return result(400,{error:'Account and explicit deletion confirmation required'});
  const uid = input.user_id.toLowerCase();
  if (uid === ctx.user.id.toLowerCase()) return result(403,{error:'You cannot delete your own account'});
  const db = ctx.admin;
  const {data:member,error:lookupError} = await db.from('ymcinema_memberships').select('role').eq('user_id',uid).maybeSingle();
  if (lookupError) throw lookupError;
  if (!member) return result(404,{error:'Account not found'});
  if (member.role !== 'member') return result(403,{error:'Administrator accounts are protected'});

  // Delete the Auth account first. If a foreign key or Storage ownership blocks
  // it, do NOT delete membership, devices or profiles as a workaround.
  const {error:authError} = await db.auth.admin.deleteUser(uid,false);
  if (authError && !missingUser(authError)) {
    return result(409,{error:'Supabase could not delete the authentication account. No application records were removed. You can suspend access instead.'});
  }

  // Most installations cascade the related rows when auth.users is deleted.
  // Idempotent cleanup handles any remaining owner-scoped rows, including
  // records left behind by a previous failed cleanup. Membership is last so
  // the admin can retry any incomplete cleanup from the same dashboard row.
  for (const table of ['ymcinema_stream_sessions','ymcinema_devices','ymcinema_viewer_profiles','ymcinema_memberships']) {
    try {
      const {error} = await db.from(table).delete().eq('user_id',uid);
      if (error) throw error;
    } catch {
      return result(500,{auth_deleted:true,error:'Sign-in account removed, but some account records could not be cleaned up. Refresh; if the account remains listed, retry Delete. Otherwise report this warning.'});
    }
  }
  return result(200,{ok:true,user_id:uid});
}
