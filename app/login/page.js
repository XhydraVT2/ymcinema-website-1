import { Suspense } from 'react';
import YmLoginForm from '../../components/YmLoginForm';
export default function LoginPage() {
  return <Suspense fallback={<main className="ym-auth-stage">Loading…</main>}><YmLoginForm /></Suspense>;
}
