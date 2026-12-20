"use client";

import Link from "next/link";
import { PRIVACY_URL, TERMS_URL } from "@/lib/site";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, emailProblem, recallEmail, rememberEmail } from "@/lib/api";
import { trackMeta } from "@/lib/metaPixel";
import { AlertCircle, Spinner } from "../icons";
import s from "./auth.module.css";

type Mode = "signup" | "login";

const COPY = {
  signup: {
    title: "Create your account",
    lead: "Free to start. No card needed.",
    button: "Create account",
    busy: "Creating account…",
    endpoint: "/v1/auth/signup",
  },
  login: {
    title: "Welcome back",
    lead: "See what your ads did today.",
    button: "Email me a sign-in link",
    busy: "Sending link…",
    endpoint: "/v1/auth/login",
  },
} as const;

export function EmailForm({ mode, notice }: { mode: Mode; notice?: string }) {
  const c = COPY[mode];
  const router = useRouter();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(notice ?? null);
  const [busy, setBusy] = useState(false);

  // Prefill when coming back from "Use a different email".
  useEffect(() => {
    const saved = recallEmail();
    if (saved) setEmail(saved);
  }, []);

  // Checked when you leave the field, not while you type; cleared as soon as you edit.
  const onBlur = () => {
    if (email.trim()) setFieldError(emailProblem(email));
  };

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
    const res = await api(c.endpoint, { method: "POST", body: { email: value } });
    if (res.ok) {
      rememberEmail(value);
      // The event Meta ads optimize for: someone started signing up.
      if (mode === "signup") trackMeta("Lead");
      router.push(`/check-email?from=${mode}`);
      return; // keep the loading state until the next screen opens
    }
    setBusy(false);
    if (res.error.field === "email") {
      setFieldError(res.error.message);
      inputRef.current?.focus();
    } else {
      setPageError(res.error.message);
    }
  };

  const errId = `${id}-error`;
  return (
    <>
      <h1 className={`serif ${s.title}`}>{c.title}</h1>
      <p className={s.lead}>{c.lead}</p>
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
            placeholder="you@yourbusiness.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldError) setFieldError(null);
            }}
            onBlur={onBlur}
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
          {busy ? c.busy : c.button}
        </button>

        {mode === "signup" ? (
          <p className={s.fine}>
            By continuing you agree to the{" "}
            <a className={s.link} href={TERMS_URL}>
              Terms
            </a>{" "}
            and{" "}
            <a className={s.link} href={PRIVACY_URL}>
              Privacy policy
            </a>
            .
          </p>
        ) : (
          <p className={s.fine}>No password. We send a link that signs you in.</p>
        )}
      </form>

      <p className={s.alt}>
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <Link className={s.link} href="/login">
              Log in
            </Link>
          </>
        ) : (
          <>
            New to Thrive?{" "}
            <Link className={s.link} href="/signup">
              Create an account
            </Link>
          </>
        )}
      </p>
    </>
  );
}
