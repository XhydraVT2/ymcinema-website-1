import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getYmIdentity } from '../../lib/ym-auth/admin';
import YmAccountCard from '../../components/YmAccountCard';
export const dynamic = 'force-dynamic';
export default async function YmAccount() {
  const {user, membership}=await getYmIdentity();
  if(!user) redirect('/login?next=/account');
  return <><YmAccountCard email={user.email} membership={membership} userId={user.id} />{process.env.YM_TV_ENABLED === 'true' && <div style={{textAlign:'center',padding:'0 0 32px'}}><Link className="ym-auth-primary ym-auth-inline" href="/account/tv">Activate a TV</Link></div>}</>;
}
