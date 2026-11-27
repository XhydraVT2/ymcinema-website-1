import Link from 'next/link';

export const metadata = { title: 'Welcome | YMCINEMA', robots: { index: false, follow: false } };
export default async function WelcomePage({ searchParams }) {
  const params = await searchParams;
  const raw = params?.next || '/';
  const next = typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/';
  return <main className="ym-private-welcome">
    <div className="ym-welcome-noise" aria-hidden="true" />
    <header className="ym-welcome-bar"><Link href="/welcome" className="ym-welcome-wordmark"><span className="ym-welcome-symbol">✦</span> <b>YM</b>CINEMA</Link><Link className="ym-welcome-signin" href={`/login?next=${encodeURIComponent(next)}`}>Sign In <span aria-hidden="true">↗</span></Link></header>
    <div className="ym-welcome-layout">
      <div className="ym-welcome-copy">
        <div className="ym-welcome-eyebrow"><span /> AN EXCLUSIVE CINEMA EXPERIENCE</div>
        <h1>Every story.<br/><em>One destination.</em></h1>
        <p>Your private world of cinematic entertainment awaits. Explore new favorites and rediscover the stories you love.</p>
        <Link className="ym-welcome-cta" href={`/login?next=${encodeURIComponent(next)}`}><span>Enter YMCINEMA</span><span className="ym-welcome-cta-arrow" aria-hidden="true">↗</span></Link>
        <div className="ym-welcome-access"><span className="ym-welcome-access-dot"/> Access by personal invitation only</div>
      </div>
      <div className="ym-welcome-art" aria-hidden="true">
        <div className="ym-welcome-poster ym-welcome-poster-back"><span>YMCINEMA ORIGINAL EXPERIENCE</span><i /></div>
        <div className="ym-welcome-poster ym-welcome-poster-mid"><span>DISCOVER THE EXTRAORDINARY</span><i /></div>
        <div className="ym-welcome-poster ym-welcome-poster-front"><span>WELCOME TO YOUR CINEMA</span><div className="ym-welcome-poster-mark">YM<span>CINEMA</span></div><i /></div>
        <div className="ym-welcome-glow" />
      </div>
    </div>
    <footer className="ym-welcome-footer"><span>YMCINEMA · MOVIES MASTI MAGIC</span><span>PRIVATE ACCESS EXPERIENCE</span></footer>
  </main>;
}
