import { redirect } from 'next/navigation';
import { getYmIdentity } from '../../lib/ym-auth/admin';
import YmAdminDashboard from '../../components/YmAdminDashboard';
export const dynamic = 'force-dynamic';
export default async function YmAdmin() {
  const {user,membership}=await getYmIdentity();
  if(!user) redirect('/login?next=/admin');
  if(membership?.role !== 'admin' || membership?.status !== 'active' ||
    (membership?.expires_at && new Date(membership.expires_at).getTime() <= Date.now())) redirect('/account');
  return <YmAdminDashboard />;
}
