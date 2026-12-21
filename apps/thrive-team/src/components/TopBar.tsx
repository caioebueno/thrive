"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import r from "./journal/review.module.css";
import { Logo } from "./Logo";
import s from "./team.module.css";

/** Logo and TEAM on the left; when signed in, the staff email and Log out on the right. Same colour as the page. */
export function TopBar({ email, environment }: { email?: string | null; environment?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [toReview, setToReview] = useState<number | null>(null);
  useEffect(() => {
    if (!email) return;
    api<{ entries: unknown[] }>("/v1/team/journal").then((res) => res.ok && setToReview(res.data.entries.length));
  }, [email, path]);
  const logOut = async () => {
    await api("/v1/team/auth/logout", { method: "POST" });
    router.replace("/login");
  };
  return (
    <header className={s.top}>
      <Link href={email ? "/companies" : "/login"} className={s.brand} aria-label="Thrive team home">
        <Logo height={24} />
        <span className={s.badge}>Team</span>
      </Link>
      {environment && environment !== "production" && (
        <span className={s.envPill} title="This isn't the live database">
          {environment === "local" ? "Local" : "Staging"}
        </span>
      )}
      {email && (
        <nav className={s.nav} aria-label="Team">
          <Link href="/companies" aria-current={path.startsWith("/companies") ? "page" : undefined}>
            Companies
          </Link>
          <Link href="/journal" aria-current={path.startsWith("/journal") ? "page" : undefined}>
            Journal to review
            {toReview ? <span className={r.navCount}>{toReview}</span> : null}
          </Link>
          <Link href="/data-stores" aria-current={path.startsWith("/data-stores") ? "page" : undefined}>
            Data stores
          </Link>
        </nav>
      )}
      {email && (
        <div className={s.who}>
          <span className={s.email}>{email}</span>
          <button type="button" className={s.textBtn} onClick={logOut}>
            Log out
          </button>
        </div>
      )}
    </header>
  );
}
