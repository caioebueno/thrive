"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "../Logo";
import { Settings } from "../icons";
import s from "./app.module.css";

const TABS = [
  { href: "/journal", label: "Journal" },
  { href: "/results", label: "Results" },
  { href: "/ads", label: "Ads" },
];

/**
 * Floating top bar. Clear at the top of the page; turns to glass over the first 24px of scroll.
 * Browsers with scroll-driven animations do that in CSS; the others get a class after 8px.
 */
export function TopBar() {
  const path = usePathname();
  const scrolled = useScrolledFallback();
  const here = (href: string) => path === href || path.startsWith(`${href}/`);

  return (
    <header className={s.tbw}>
      <div className={`${s.tb} ${scrolled ? s.glass : ""}`}>
        <Link href="/journal" className={s.logo} aria-label="Thrive, go to Journal">
          <Logo height={28} />
        </Link>
        <nav className={s.tabs} aria-label="Main">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} className={s.tab} aria-current={here(t.href) ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        <Link href="/settings" className={s.settings} aria-current={here("/settings") ? "page" : undefined}>
          <Settings />
          <span className={s.settingsLabel}>Settings</span>
        </Link>
      </div>
    </header>
  );
}

function useScrolledFallback(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline: scroll()")) return;
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  return scrolled;
}
