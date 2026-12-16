import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "../Logo";
import { pickArt } from "./Arts";
import s from "./auth.module.css";

/**
 * Form on the left; on the right one of the 4 arts, picked at random each visit,
 * or `aside` (the setup steps) when given.
 */
export function AuthShell({ children, aside, asideLabel }: { children: ReactNode; aside?: ReactNode; asideLabel?: string }) {
  const Art = pickArt();
  return (
    <div className={s.shell}>
      <header className={s.logo}>
        <Logo />
      </header>
      <main className={s.main}>
        <div className={s.form}>{children}</div>
      </main>
      <footer className={s.footer}>
        <Link href="/privacy">Privacy</Link>
        <span aria-hidden="true">·</span>
        <Link href="/terms">Terms</Link>
        <span aria-hidden="true">·</span>
        <Link href="/help">Help</Link>
      </footer>
      <aside className={s.side} aria-label={asideLabel ?? "What Thrive does"}>
        {aside ?? <Art />}
      </aside>
    </div>
  );
}
