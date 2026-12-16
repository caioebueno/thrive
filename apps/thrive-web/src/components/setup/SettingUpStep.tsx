"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, type ApiErrorBody } from "@/lib/api";
import { STEP_PATH, useMe } from "@/lib/session";
import a from "../auth/auth.module.css";
import { AlertCircle, Spinner } from "../icons";
import { StepLoading } from "./StepLoading";
import s from "./setup.module.css";

interface SetupStatus {
  status: "running" | "ready" | "failed";
  business_name: string | null;
  notify_email: string;
  error: ApiErrorBody | null;
}

/** The API spec asks for a poll every 5 seconds: the screen promises no time, so it shows no progress. */
const POLL_MS = 5000;

/** Setting up: shown after the budget until setup finishes, then opens the app. Nothing else is reachable. */
export function SettingUpStep() {
  const me = useMe((step) => step === "setting_up");
  const router = useRouter();
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [busy, setBusy] = useState<"retry" | "logout" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const poll = useCallback(async () => {
    const res = await api<SetupStatus>("/v1/setup");
    if (!res.ok) {
      if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
      // wrong_step and network errors: keep the last answer and ask again on the next poll.
      return;
    }
    if (res.data.status === "ready") {
      router.replace(STEP_PATH.ready);
      return;
    }
    setSetup(res.data);
  }, [router]);

  useEffect(() => {
    if (!me) return;
    void poll();
    const id = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(id);
  }, [me, poll]);

  async function retry() {
    setBusy("retry");
    setActionError(null);
    const res = await api<{ status: SetupStatus["status"] }>("/v1/setup/retry", { method: "POST" });
    setBusy(null);
    if (!res.ok) return setActionError(res.error.message);
    await poll();
  }

  async function logOut() {
    setBusy("logout");
    await api("/v1/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (!me || !setup) return <StepLoading title="Setting up" />;

  const name = setup.business_name ?? me.business?.name ?? "your business";
  const failed = setup.status === "failed";

  return (
    <>
      {failed ? (
        <>
          <h1 className={`serif ${a.title}`}>We couldn’t finish setting up</h1>
          <div className={a.fields}>
            <ErrorLine message={actionError ?? setup.error?.message ?? "Something went wrong on our side. Try again in a moment."} />
            <button type="button" className={a.primary} onClick={retry} aria-busy={busy === "retry"} disabled={busy !== null}>
              {busy === "retry" ? (
                <>
                  <Spinner />
                  Trying again
                </>
              ) : (
                "Try again"
              )}
            </button>
          </div>
        </>
      ) : (
        <div role="status">
          <span className={s.pulse} aria-hidden="true">
            <span className={s.pulseRing} />
            <span className={s.pulseRing} />
            <span className={s.pulseDot} />
          </span>
          <p className={s.eyebrow}>Setting up</p>
          <h1 className={`serif ${a.title}`}>
            We’re getting to know <span className={s.nameLine}>{name}</span>
          </h1>
          <p className={a.lead}>We’ll email you when your first day is ready.</p>
          <p className={s.emailChip}>
            <MailIcon />
            <span>{setup.notify_email}</span>
          </p>
          <p className={s.note}>You can close this tab.</p>
        </div>
      )}
      <button type="button" className={s.logout} onClick={logOut} disabled={busy !== null}>
        Log out
      </button>
    </>
  );
}

function ErrorLine({ message }: { message: string }) {
  return (
    <div className={a.pageError} role="alert">
      <span className={a.icon}>
        <AlertCircle />
      </span>
      <span>{message}</span>
    </div>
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
