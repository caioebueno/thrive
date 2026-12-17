"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { api, emailProblem } from "@/lib/api";
import { AlertCircle, Spinner } from "../icons";
import s from "../auth/auth.module.css";

/** Sign-in for Thrive staff. Only addresses on the server's team list get a link; everyone sees the same answer. */
export function TeamLoginForm({ notice }: { notice?: string }) {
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

  if (sentTo) {
    return (
      <>
        <h1 className={`serif ${s.title}`}>Check your email</h1>
        <p className={s.lead}>
          If <strong>{sentTo}</strong> is on the team list, we sent it a sign-in link. It works once and expires in 15 minutes.
        </p>
        <p className={s.alt}>
          <button type="button" className={s.link} onClick={() => setSentTo(null)}>
            Use a different email
          </button>
        </p>
      </>
    );
  }

  const errId = `${id}-error`;
  return (
    <>
      <h1 className={`serif ${s.title}`}>Thrive team</h1>
      <p className={s.lead}>Sign in with your Thrive email to see every company.</p>
      <form className={s.fields} onSubmit={onSubmit} noValidate>
        <div className={s.field}>
          <label className={s.label} htmlFor={id}>
            Email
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
              <span className={s.icon}>
                <AlertCircle />
              </span>
              {fieldError}
            </span>
          )}
        </div>

        {pageError && (
          <div className={s.pageError} role="alert">
            <span className={s.icon}>
              <AlertCircle />
            </span>
            <span>{pageError}</span>
          </div>
        )}

        <button type="submit" className={s.primary} aria-busy={busy} disabled={busy}>
          {busy && <Spinner />}
          {busy ? "Sending link…" : "Email me a sign-in link"}
        </button>
        <p className={s.fine}>For Thrive staff only. No password: we send a link that signs you in.</p>
      </form>
    </>
  );
}
