import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "../Logo";
import { pickArt } from "./Arts";
import s from "./auth.module.css";

/** Log in, sign up and check email: form on the left, one of the 4 arts on the right, picked at random each visit. */
export function AuthShell({ children }: { children: ReactNode }) {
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
      <aside className={s.side} aria-label="What Thrive does">
        <Art />
      </aside>
    </div>
  );
}
