"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, recallEmail } from "@/lib/api";
import { AlertCircle, Spinner } from "../icons";
import s from "./auth.module.css";

export function CheckEmail({ from }: { from: "signup" | "login" }) {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = recallEmail();
    if (saved) setEmail(saved);
    else router.replace(`/${from}`);
  }, [from, router]);

  const resend = async () => {
    if (state === "sending" || !email) return;
    setState("sending");
    setError(null);
    const res = await api("/v1/auth/link/resend", { method: "POST", body: { email } });
    if (res.ok) {
      setState("sent");
    } else {
      setState("idle");
      setError(res.error.message);
    }
  };

  if (!email) return null;

  return (
    <>
      <h1 className={`serif ${s.title}`}>Check your email</h1>
      <p className={s.lead}>
        We sent a sign-in link to <strong>{email}</strong>.
      </p>
      <div className={s.fields}>
        {error && (
          <div className={s.pageError} role="alert">
            <span className={s.icon}>
              <AlertCircle />
            </span>
            <span>{error}</span>
          </div>
        )}
        <div className={s.actions}>
          {state === "sent" ? (
            <span className={s.sent} role="status">
              Sent. Check your inbox.
            </span>
          ) : (
            <button type="button" className={s.link} onClick={resend} disabled={state === "sending"} aria-busy={state === "sending"}>
              {state === "sending" ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Spinner />
                  Sending…
                </span>
              ) : (
                "Resend link"
              )}
            </button>
          )}
          <span className={s.sep} aria-hidden="true">
            ·
          </span>
          <Link className={s.link} href={`/${from}`}>
            Use a different email
          </Link>
        </div>
      </div>
      <p className={s.alt}>Can’t find it? Check spam or promotions.</p>
    </>
  );
}
