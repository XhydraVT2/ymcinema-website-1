import { getYmIdentity } from '../../../lib/ym-auth/admin';
import { redirect } from 'next/navigation';
import TvApproval from './TvApproval';
export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false},referrer:'no-referrer'};
export default async function TvPage({searchParams}) {
  if(process.env.YM_TV_ENABLED!=='true'||process.env.YM_PRIVATE_ACCESS_ENABLED!=='true') return <main className="ym-auth-stage">TV activation is not enabled.</main>;
  const params=await searchParams;
  const code=typeof params.code==='string'?params.code.slice(0,32):'';
  const {user}=await getYmIdentity();
  if(!user) redirect('/login?next='+encodeURIComponent('/account/tv?code='+encodeURIComponent(code)));
  return <TvApproval code={code} email={user.email}/>;
}
