"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { AlertCircle } from "./Icons";
import { emailError } from "@/lib/email";
import { ApiError, sendMagicLink } from "@/lib/api";

type Props = { intent: "login" | "signup"; cta: string; busy: string };

export function EmailForm({ intent, cta, busy }: Props) {
  const router = useRouter();
  const id = useId();
  const [email, setEmail] = useState("");
  const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const err = emailError(email);
    setFieldErr(err);
    if (err) {
      document.getElementById(id)?.focus();
      return;
    }
    setPageErr(null);
    setSending(true);
    const clean = email.trim().toLowerCase();
    try {
      await sendMagicLink(clean, intent);
      router.push(`/check-email?email=${encodeURIComponent(clean)}&from=${intent}`);
    } catch (x) {
      setSending(false);
      if (x instanceof ApiError && x.status === 400) setFieldErr(x.message);
      else if (x instanceof ApiError && x.status === 429) setPageErr("Too many tries. Wait a minute and try again.");
      else setPageErr("We couldn’t send the link. Check your connection and try again.");
    }
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {pageErr && (
        <div className="page-err" role="alert"><AlertCircle />{pageErr}</div>
      )}
      <div>
        <label className="label" htmlFor={id}>Email</label>
        <input
          id={id}
          className="fld"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoFocus
          placeholder="you@yourbusiness.com"
          value={email}
          disabled={sending}
          aria-invalid={fieldErr ? true : undefined}
          aria-describedby={fieldErr ? `${id}-err` : undefined}
          onChange={(e) => { setEmail(e.target.value); if (fieldErr) setFieldErr(null); }}
          onBlur={() => { if (email.trim()) setFieldErr(emailError(email)); }}
        />
        {fieldErr && (
          <p id={`${id}-err`} className="help-err" style={{ margin: "8px 0 0" }}><AlertCircle size={14} />{fieldErr}</p>
        )}
      </div>
      <button type="submit" className="b b-lg bp" aria-busy={sending || undefined} disabled={sending}>
        {sending && <span className="spin" />}
        {sending ? busy : cta}
      </button>
    </form>
  );
}
