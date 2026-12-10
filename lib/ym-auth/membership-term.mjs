export const ACCESS_PLANS = ['trial','monthly','unlimited'];
export const isMemberId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

// null = no name yet. undefined = invalid.
export function normalizeAdminName(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const name = value.trim();
  if ([...name].length > 80 || /[\u0000-\u001f\u007f]/.test(name)) return undefined;
  return name || null;
}

// Calendar month in Panama (UTC-05:00, no seasonal clock changes).
// Clamp to the last day of shorter months, preserving local time.
export function addPanamaMonth(value) {
  const local = new Date(new Date(value).getTime() - 5*60*60*1000);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth()+1);
  const end = new Date(local);
  end.setUTCMonth(end.getUTCMonth()+1,0);
  local.setUTCDate(Math.min(day,end.getUTCDate()));
  return new Date(local.getTime()+5*60*60*1000);
}
export function invitationExpiry(plan, now = Date.now()) {
  if (plan === 'unlimited') return null;
  if (plan === 'trial') return new Date(now + 48*60*60*1000).toISOString();
  if (plan === 'monthly') return addPanamaMonth(now).toISOString();
  throw new Error('Invalid access plan');
}
export function accessLabel(member, now=Date.now()) {
  if (member.role === 'admin') return {plan:'Administrator',state:'Unlimited',tone:'unlimited'};
  const plan = member.access_plan === 'trial' ? '2-day trial' :
    member.access_plan === 'monthly' ? 'Monthly access' :
    member.expires_at ? 'Timed access' : 'No expiry';
  if (member.status === 'suspended') return {plan,state:'Suspended',tone:'expired'};
  if (member.status !== 'active') return {plan,state:'Inactive',tone:'expired'};
  if (member.expires_at && Date.parse(member.expires_at) <= now) return {plan,state:'Expired',tone:'expired'};
  return {plan,state:'Active',tone:member.access_plan === 'trial' ? 'trial' : 'active'};
}
export function formatMemberExpiry(value) {
  if (!value) return 'No expiration';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Invalid expiry';
  return new Intl.DateTimeFormat('en-US',{timeZone:'America/Panama',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(date);
}
