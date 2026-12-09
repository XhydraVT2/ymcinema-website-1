"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import YmProfileMenu from "./YmProfileMenu";

const LINKS = [
  { href: "/", label: "Home", on: (p) => p === "/" },
  { href: "/bollywood", label: "Bollywood", on: (p) => p === "/bollywood" || p.startsWith("/browse/bollywood") },
  { href: "/hollywood", label: "Hollywood", on: (p) => p === "/hollywood" || p.startsWith("/browse/hollywood") },
  { href: "/series", label: "Series", on: (p) => p === "/series" || p.startsWith("/browse/hindi-series") },
  { href: "/tv-shows", label: "TV Shows", on: (p) => p === "/tv-shows" || p.startsWith("/browse/tv") || p.startsWith("/tv/") },
  { href: "/anime", label: "Anime", on: (p) => p === "/anime" || p.startsWith("/anime/") || p.startsWith("/browse/anime-") },
  { href: "/live-tv", label: "Live TV", on: (p) => p === "/live-tv" || p.startsWith("/live-tv/") },
  { href: "/music", label: "Music", on: (p) => p.startsWith("/music") },
];

function NavIcon({ name }) {
  const common = { viewBox: "0 0 24 24", width: 21, height: 21, fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  if (name === "home") return <svg {...common}><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/></svg>;
  if (name === "film") return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/></svg>;
  if (name === "tv") return <svg {...common}><rect x="3" y="6" width="18" height="14" rx="3"/><path d="m9 3 3 3 3-3M9 12l5 2.8v-5.6Z"/></svg>;
  if (name === "search") return <svg {...common}><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>;
  if (name === "more") return <svg {...common}><path d="M4 7h16M4 12h16M4 17h16"/></svg>;
  return null;
}

export default function Navbar({ viewerProfilesEnabled = false }) {
  const path = usePathname() || "/";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => { setMobileMenuOpen(false); setOpen(false); }, [path]);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event) => { if (event.key === "Escape") setMobileMenuOpen(false); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  function submit(e) {
    e.preventDefault();
    const v = q.trim();
    if (!v) return;
    router.push(`/search?q=${encodeURIComponent(v)}`);
    setOpen(false);
    setMobileMenuOpen(false);
    setQ("");
  }

  // Invitation and sign-in experiences retain their own premium navigation.
  if (["/welcome", "/login", "/activate", "/reset-password"].includes(path)) return null;
  const hideMobileDock = ["/watch/", "/more-streams/", "/test-stream", "/special-request/"].some((prefix) => path.startsWith(prefix));
  const otherSection = LINKS.filter((l) => !["/", "/bollywood", "/series", "/live-tv"].includes(l.href)).some((l) => l.on(path));

  return (
    <>
      <header className="nav glass">
        <Link href="/" className="nav-logo" aria-label="YMCINEMA home">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 9h18v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9Z" />
            <path d="m3 9 2.5-5 3 .6L6 9.6M9.5 4.6l3 .6L10 10.2M13.5 5.4l3 .6L14 11M17.5 6.2l3 .6" />
          </svg>
          <span>YMCINEMA</span>
        </Link>
        <nav className="nav-links" aria-label="Main navigation">
          {LINKS.map((l) => (
            <Link key={l.label} href={l.href} className={l.on(path) ? "on" : ""} aria-current={l.on(path) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="nav-right">
          {open && (
            <form onSubmit={submit} className="ym-header-search">
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search movies & shows…" aria-label="Search movies and shows" />
            </form>
          )}
          <button type="button" className="icon-btn" aria-label={open ? "Close search" : "Open search"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <NavIcon name="search" />
          </button>
          <YmProfileMenu viewerProfilesEnabled={viewerProfilesEnabled} />
        </div>
      </header>

      {!hideMobileDock && <>
        {mobileMenuOpen && (
          <>
            <button type="button" className="ym-mobile-menu-backdrop" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation menu" />
            <nav className="ym-mobile-menu-panel" aria-label="All YMCINEMA sections" id="ym-mobile-menu-panel">
              <div className="ym-mobile-menu-title"><span>Explore YMCINEMA</span><button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">✕</button></div>
              <div className="ym-mobile-menu-grid">
                {LINKS.map((l) => <Link href={l.href} key={l.href} className={l.on(path) ? "on" : ""} aria-current={l.on(path) ? "page" : undefined} onClick={() => setMobileMenuOpen(false)}>{l.label}</Link>)}
                <Link href="/account" onClick={() => setMobileMenuOpen(false)}>My Account</Link>
              </div>
              <p>Movies Masti Magic · Discover your next favorite.</p>
            </nav>
          </>
        )}
        <nav className="ym-mobile-bottom-nav" aria-label="Mobile navigation">
          <Link href="/" aria-current={path === "/" ? "page" : undefined} className={path === "/" ? "on" : ""}><NavIcon name="home"/><span>Home</span></Link>
          <Link href="/bollywood" aria-current={LINKS[1].on(path) ? "page" : undefined} className={LINKS[1].on(path) ? "on" : ""}><NavIcon name="film"/><span>Bollywood</span></Link>
          <Link href="/series" aria-current={LINKS[3].on(path) ? "page" : undefined} className={LINKS[3].on(path) ? "on" : ""}><NavIcon name="tv"/><span>Series</span></Link>
          <Link href="/live-tv" aria-current={path.startsWith("/live-tv") ? "page" : undefined} className={path.startsWith("/live-tv") ? "on" : ""}><NavIcon name="tv"/><span>Live TV</span></Link>
          <Link href="/search" aria-current={path.startsWith("/search") ? "page" : undefined} className={path.startsWith("/search") ? "on" : ""}><NavIcon name="search"/><span>Search</span></Link>
          <button type="button" aria-label="More sections" aria-controls="ym-mobile-menu-panel" aria-expanded={mobileMenuOpen} className={mobileMenuOpen || otherSection ? "on" : ""} onClick={() => setMobileMenuOpen((v) => !v)}><NavIcon name="more"/><span>More</span></button>
        </nav>
      </>}
    </>
  );
}
