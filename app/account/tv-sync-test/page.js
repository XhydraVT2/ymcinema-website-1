import { redirect } from 'next/navigation';
import { getYmIdentity } from '../../../lib/ym-auth/admin';
import { activeMembership } from '../../../lib/ym-auth/tv-token.mjs';
import TvSyncPilot from './TvSyncPilot';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'YMCINEMA · TV sync test', robots: { index: false, follow: false } };
export default async function TvSyncTest() {
  const {user,membership} = await getYmIdentity();
  if (!user) redirect('/login?next=/account/tv-sync-test');
  if (!activeMembership(membership)) redirect('/account');
  return <TvSyncPilot/>;
}
