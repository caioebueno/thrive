"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, load, preload } from "@/lib/api";
import { rememberStep, STEP_PATH, useMe, type Me, type Step } from "@/lib/session";
import { AlertCircle, ArrowLeft, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
import { StepLoading } from "./StepLoading";

interface Budget {
  weekly_amount_cents: number | null;
  suggested_cents: number;
  min_cents: number;
  currency: string;
}

/** Digits after the decimal point: 2 for USD, 0 for JPY. */
function digitsOf(currency: string): number {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** The currency sign and which side of the number it goes on: "$" before, "kr" after. */
function signOf(currency: string): { sign: string; after: boolean } {
  try {
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency }).formatToParts(1);
    const i = parts.findIndex((p) => p.type === "currency");
    const n = parts.findIndex((p) => p.type === "integer");
    return { sign: parts[i]?.value ?? currency, after: i > n };
  } catch {
    return { sign: currency, after: true };
  }
}

/** Minor units → what goes in the field: 10000 → "100", 3550 → "35.50". */
function toField(minor: number, digits: number): string {
  const v = minor / 10 ** digits;
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
}

/** "$35", "$35.50", "¥1,050" */
function money(minor: number, currency: string, digits: number): string {
  const v = minor / 10 ** digits;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: Number.isInteger(v) ? 0 : digits,
    }).format(v);
  } catch {
    return `${v} ${currency}`;
  }
}

/** What they typed → minor units, or an error that says how to fix it. */
function parseAmount(text: string, digits: number): { minor: number } | { error: string } {
  const v = text.replace(/[\s,]/g, "");
  if (!v) return { error: "Enter an amount, like 100." };
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^(\\d+)(\\.\\d{1,${digits}})?$|^\\.\\d{1,${digits}}$`);
  if (!pattern.test(v)) {
    return { error: digits === 0 ? "Use whole numbers only, like 100." : "Use numbers only, like 100 or 99.50." };
  }
  const minor = Math.round(Number(v) * 10 ** digits);
  if (minor <= 0) return { error: "Enter an amount more than 0." };
  return { minor };
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function BudgetStep() {
  const me = useMe((step) => step === "budget");
  const router = useRouter();
  const [budget, setBudget] = useState<Budget | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    void load<Budget>("/v1/budget").then((res) => {
      if (res.ok) return setBudget(res.data);
      if (res.error.code === "not_signed_in") return router.replace("/login?error=not_signed_in");
      if (res.error.code === "not_connected") return router.replace(STEP_PATH.pick_assets);
      setLoadError(res.error.message);
    });
  }, [me, router]);

  if (loadError) return <ErrorLine message={loadError} />;
  if (!me || !budget) return <StepLoading title="Set your budget" lead="The most we’ll ever spend. Often less, never more." />;
  return <BudgetForm me={me} budget={budget} />;
}

function BudgetForm({ me, budget }: { me: Me; budget: Budget }) {
  const router = useRouter();
  const digits = digitsOf(budget.currency);
  const { sign, after } = signOf(budget.currency);
  const [value, setValue] = useState(() => toField(budget.weekly_amount_cents ?? budget.suggested_cents, digits));
  const [busy, setBusy] = useState<"save" | "back" | null>(null);
  const [errors, setErrors] = useState<{ amount?: string; page?: string }>({});
  const inputRef = useRef<HTMLInputElement>(null);
  // One key per visit, so a double tap or a retry after a lost response starts setup once.
  const key = useRef(newKey());

  const tooLow = `The lowest Meta allows for this ad account is ${money(budget.min_cents, budget.currency, digits)} a week.`;

  /** The screen is out of date: open the one for the current step. */
  const reopen = async () => {
    const res = await api<{ onboarding: { step: Step } }>("/v1/me");
    router.replace(res.ok ? STEP_PATH[res.data.onboarding.step] : "/login?error=not_signed_in");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const parsed = parseAmount(value, digits);
    if ("error" in parsed) {
      setErrors({ amount: parsed.error });
      return inputRef.current?.focus();
    }
    if (parsed.minor < budget.min_cents) {
      setErrors({ amount: tooLow });
      return inputRef.current?.focus();
    }
    setBusy("save");
    const res = await api<{ step: Step }>("/v1/budget", {
      method: "PUT",
      body: { weekly_amount_cents: parsed.minor },
      headers: { "Idempotency-Key": key.current },
    });
    if (res.ok) {
      rememberStep(res.data.step);
      return router.push(STEP_PATH[res.data.step]);
    }
    setBusy(null);
    if (res.error.code === "not_signed_in") return router.replace("/login?error=not_signed_in");
    if (res.error.code === "wrong_step") return reopen();
    if (res.error.field === "weekly_amount_cents") {
      setErrors({ amount: res.error.message });
      return inputRef.current?.focus();
    }
    setErrors({ page: res.error.message });
  };

  const goBack = async () => {
    if (busy) return;
    setBusy("back");
    const res = await api<{ step: Step }>("/v1/setup/back", { method: "POST" });
    if (res.ok) {
      rememberStep(res.data.step);
      preload("/v1/business");
      return router.push(STEP_PATH[res.data.step]);
    }
    setBusy(null);
    if (res.error.code === "wrong_step") return reopen();
    setErrors({ page: res.error.message });
  };

  const signEl = <span className={s.moneySign}>{sign}</span>;

  return (
    <>
      {me.onboarding.can_go_back && (
        <button type="button" className={s.back} onClick={goBack} disabled={busy !== null}>
          <ArrowLeft />
          Back
        </button>
      )}
      <h1 className={`serif ${a.title}`}>Set your budget</h1>
      <p className={a.lead}>The most we’ll ever spend. Often less, never more.</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <div className={a.field}>
          <label className={a.label} htmlFor="weekly-budget">
            Weekly budget
          </label>
          <div className={s.money} data-invalid={errors.amount ? true : undefined}>
            {!after && signEl}
            <input
              ref={inputRef}
              id="weekly-budget"
              className={s.moneyInput}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                if (errors.amount) setErrors({ ...errors, amount: undefined });
              }}
              inputMode={digits === 0 ? "numeric" : "decimal"}
              autoComplete="off"
              maxLength={12}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? "weekly-budget-error" : undefined}
            />
            {after && signEl}
          </div>
          {errors.amount && (
            <p id="weekly-budget-error" className={a.fieldError}>
              {errors.amount}
            </p>
          )}
        </div>
        {errors.page && <ErrorLine message={errors.page} />}
        <button type="submit" className={a.primary} aria-busy={busy === "save"}>
          {busy === "save" ? (
            <>
              <Spinner />
              Starting…
            </>
          ) : (
            "Start setting up"
          )}
        </button>
      </form>
      <p className={`${s.note} ${s.budgetNote}`}>Meta charges your card. You can change this any time.</p>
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
