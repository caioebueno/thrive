"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { api, emailProblem } from "@/lib/api";
import { AlertCircle, Spinner } from "./icons";
import { TopBar } from "./TopBar";
import s from "./team.module.css";

/**
 * Staff sign-in. Every address gets the same answer, so the screen never says whether an email is on the team list.
 */
export function LoginScreen({ notice }: { notice?: string }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(notice ?? null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = emailProblem(email);
    if (problem) {
      setFieldError(problem);
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setPageError(null);
    const value = email.trim().toLowerCase();
    const res = await api("/v1/team/auth/login", { method: "POST", body: { email: value } });
    setBusy(false);
    if (res.ok) return setSentTo(value);
    if (res.error.field === "email") {
      setFieldError(res.error.message);
      inputRef.current?.focus();
    } else {
      setPageError(res.error.message);
    }
  };

  const errId = `${id}-error`;
  return (
    <div className={s.authPage}>
      <TopBar />
      <main className={s.authMain}>
        <div className={s.authBox}>
          {sentTo ? (
            <>
              <div className={s.authHead}>
                <h1 className={`serif ${s.authTitle}`}>Check your email</h1>
                <p className={s.authLead}>
                  If <strong>{sentTo}</strong> is on the team list, we sent it a sign-in link. It works once, for 15 minutes.
                </p>
              </div>
              <button
                type="button"
                className={s.greenLink}
                onClick={() => {
                  setSentTo(null);
                  setTimeout(() => inputRef.current?.focus(), 0);
                }}
              >
                Use a different email
              </button>
            </>
          ) : (
            <form className={s.authForm} onSubmit={onSubmit} noValidate>
              <div className={s.authHead}>
                <h1 className={`serif ${s.authTitle}`}>Team sign in</h1>
                <p className={s.authLead}>We’ll email you a link. Only emails on the team list work.</p>
              </div>
              {pageError && (
                <div className={s.notice} role="alert">
                  <AlertCircle />
                  <span>{pageError}</span>
                </div>
              )}
              <div className={s.field}>
                <label htmlFor={id} className={s.label}>
                  Work email
                </label>
                <input
                  ref={inputRef}
                  id={id}
                  className={s.input}
                  type="email"
                  name="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="you@thrive.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldError) setFieldError(null);
                  }}
                  onBlur={() => email.trim() && setFieldError(emailProblem(email))}
                  aria-invalid={fieldError ? true : undefined}
                  aria-describedby={fieldError ? errId : undefined}
                  disabled={busy}
                />
                {fieldError && (
                  <span id={errId} className={s.fieldError} role="alert">
                    {fieldError}
                  </span>
                )}
              </div>
              <button type="submit" className={s.primary} aria-busy={busy} disabled={busy}>
                {busy && <Spinner />}
                {busy ? "Sending link…" : "Email me a sign-in link"}
              </button>
            </form>
          )}
          <p className={s.fine}>For Thrive staff only. Every company you open is logged.</p>
        </div>
      </main>
    </div>
  );
}
