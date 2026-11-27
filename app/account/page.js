import { redirect } from 'next/navigation';
import { getYmIdentity } from '../../lib/ym-auth/admin';
import YmAccountCard from '../../components/YmAccountCard';
export const dynamic = 'force-dynamic';
export default async function YmAccount() {
  const {user, membership}=await getYmIdentity();
  if(!user) redirect('/login?next=/account');
  return <YmAccountCard email={user.email} membership={membership} userId={user.id} />;
}
