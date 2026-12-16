import Link from "next/link";
import type { ReactNode } from "react";

export function AuthLayout({ children, art }: { children: ReactNode; art: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-left">
        <Link href="/login" aria-label="Thrive" style={{ display: "inline-flex", width: "fit-content" }}>
          <img src="/thrive.svg" alt="Thrive" height={28} style={{ height: 28, width: "auto", display: "block" }} />
        </Link>
        <main className="auth-main">{children}</main>
        <footer className="auth-foot">
          <a href="/privacy">Privacy</a>·<a href="/terms">Terms</a>·<a href="mailto:help@thrive.app">Help</a>
        </footer>
      </div>
      <aside className="auth-right" aria-hidden="true">{art}</aside>
    </div>
  );
}

export function AuthHead({ title, sub }: { title: string; sub: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 32 }}>
      <h1 className="ttl" style={{ fontSize: 40, lineHeight: "48px" }}>{title}</h1>
      <p style={{ margin: 0, fontSize: 16, lineHeight: "24px", color: "var(--grey)" }}>{sub}</p>
    </div>
  );
}
