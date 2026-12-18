"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { rememberStep, STEP_PATH, useMe } from "@/lib/session";
import { Logo } from "../Logo";
import s from "./settingUp.module.css";

// How often to ask whether the first plan is out. It takes hours, so there's no rush.
const POLL_MS = 30_000;

/**
 * Setting up, as on the Feed-Waiting-Design board. The owner stays here until the team publishes their
 * first plan; then the step is "ready" and this opens the journal. It doesn't show setup errors: the team handles those.
 */
export function SettingUpStep() {
  const me = useMe((step) => step === "setting_up");
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!me) return;
    let stop = false;
    const check = async () => {
      const res = await api<{ status: "running" | "ready" | "failed" }>("/v1/setup");
      if (stop || !res.ok || res.data.status !== "ready") return;
      rememberStep("ready");
      router.replace(STEP_PATH.ready);
    };
    void check();
    const id = setInterval(check, POLL_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      stop = true;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [me, router]);

  async function logOut() {
    setLeaving(true);
    await api("/v1/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Logo />
        <button type="button" className={s.logout} onClick={logOut} disabled={leaving}>
          <LogOutIcon />
          Log out
        </button>
      </header>
      <main className={s.center}>
        <div className={s.body} role="status">
          <span className={s.pulse} aria-hidden="true">
            <span className={s.ring} />
            <span className={s.ring} />
            <span className={s.dot} />
          </span>
          <span className={s.eyebrow}>Setting up</span>
          <h1 className={`serif ${s.title}`}>
            We’re getting to know
            <br />
            {me ? (me.business?.name ?? "your business") : "\u00a0"}
          </h1>
          <p className={s.lead}>We’ll email you when your first day is ready.</p>
          {me && (
            <span className={s.chip}>
              <MailIcon />
              <span>{me.user.email}</span>
            </span>
          )}
        </div>
      </main>
      <p className={s.foot}>You can close this tab.</p>
    </div>
  );
}

function LogOutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
      <polyline points="22,6 12,13 2,6" />
    </svg>
  );
}
