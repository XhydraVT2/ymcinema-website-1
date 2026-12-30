import {redirect} from 'next/navigation';
import {getYmIdentity} from '../../../lib/ym-auth/admin';
import {activeMembership} from '../../../lib/ym-auth/tv-token.mjs';
import TvPlayerTest from './TvPlayerTest';

export const dynamic='force-dynamic';
export const metadata={title:'YMCINEMA · Test Player',robots:{index:false,follow:false}};
export default async function Page({searchParams}) {
  const {user,membership}=await getYmIdentity();
  if(!user)redirect('/login?next=/account/tv-sync-test');
  if(!activeMembership(membership))redirect('/account');
  const p=await searchParams||{};
  const profileId=typeof p.profileId==='string'?p.profileId:'';
  const snapshotId=typeof p.snapshotId==='string'?p.snapshotId:'';
  const key=typeof p.key==='string'?p.key:'';
  if(!profileId||!snapshotId||!key)redirect('/account/tv-sync-test');
  return <TvPlayerTest selection={{profileId,snapshotId,key}}/>;
}
