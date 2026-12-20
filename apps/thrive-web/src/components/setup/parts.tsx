"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { rememberStep, STEP_PATH, type Me, type Step } from "@/lib/session";
import { AlertCircle, ArrowLeft, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";

export function ErrorLine({ message }: { message: string }) {
  return (
    <div className={a.pageError} role="alert">
      <span className={a.icon}>
        <AlertCircle />
      </span>
      <span>{message}</span>
    </div>
  );
}

export function BusyLabel({ busy, idle, working }: { busy: boolean; idle: string; working: string }) {
  return busy ? (
    <>
      <Spinner />
      {working}
    </>
  ) : (
    <>{idle}</>
  );
}

export function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={s.back} onClick={onClick} disabled={disabled}>
      <ArrowLeft />
      Back
    </button>
  );
}

/** Back to the step before, on the first screen of a step (Connect goes back to Your business). */
export function useStepBack(me: Me, onError: (m: string) => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const goBack = async () => {
    if (busy) return;
    setBusy(true);
    const res = await api<{ step: Step }>("/v1/setup/back", { method: "POST" });
    if (res.ok) {
      rememberStep(res.data.step);
      return router.push(STEP_PATH[res.data.step]);
    }
    setBusy(false);
    onError(res.error.message);
  };
  return { goBack: me.onboarding.can_go_back ? goBack : null, busy };
}

export function TextField({
  id,
  label,
  optional,
  value,
  onChange,
  error,
  hint,
  inputRef,
  ...rest
}: {
  id: string;
  label: string;
  optional?: boolean;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  inputRef?: React.Ref<HTMLInputElement>;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id" | "value" | "onChange">) {
  const described = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={a.field}>
      <label className={a.label} htmlFor={id}>
        {label}
        {optional && <span className={s.optional}> (optional)</span>}
      </label>
      <input
        ref={inputRef}
        id={id}
        className={a.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        {...rest}
      />
      {error && (
        <p id={`${id}-error`} className={a.fieldError}>
          {error}
        </p>
      )}
      {hint && (
        <span id={`${id}-hint`} className={s.hint}>
          {hint}
        </span>
      )}
    </div>
  );
}
