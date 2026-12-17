"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Logo } from "./Logo";
import s from "./team.module.css";

/** Logo and TEAM on the left; when signed in, the staff email and Log out on the right. Same colour as the page. */
export function TopBar({ email, environment }: { email?: string | null; environment?: string }) {
  const router = useRouter();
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
