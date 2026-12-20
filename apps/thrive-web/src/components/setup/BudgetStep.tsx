"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { api, load } from "@/lib/api";
import { applyEdit, display, formatMoney, fromMinor, moneyFormat, plainFromPaste, toMinor } from "@/lib/money";
import { rememberStep, STEP_PATH, useMe, type Me, type Step } from "@/lib/session";
import { AlertCircle, ArrowLeft, Check, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
import { StepLoading } from "./StepLoading";

interface Budget {
  weekly_amount_cents: number | null;
  suggested_cents: number;
  min_cents: number;
  currency: string;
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
  if (!me || !budget) return <StepLoading title="Your weekly ad budget" lead={LEAD} />;
  return <BudgetForm me={me} budget={budget} />;
}

const LEAD = "This is what you spend on Facebook and Instagram ads. It’s what brings you new customers.";

/** "What this money does": the budget is ad spend on Meta, and it is what brings results. */
const DOES = [
  "Pays Meta to show your ads to people near you",
  "Thrive puts it where it brings the most orders, calls and messages",
  "More budget means more people see you",
  "We never spend more than this. Often less.",
];

function BudgetForm({ me, budget }: { me: Me; budget: Budget }) {
  const router = useRouter();
  const f = useMemo(() => moneyFormat(budget.currency), [budget.currency]);
  // `plain` is the amount as typed ("1250.5"); the field shows it grouped ("1,250.5" or "1.250,5").
  const [plain, setPlain] = useState(() => fromMinor(budget.weekly_amount_cents ?? budget.suggested_cents, f.digits));
  // Where the caret goes after the field is re-rendered with new grouping.
  const caretNext = useRef<number | null>(null);
  const [busy, setBusy] = useState<"save" | "back" | null>(null);
  const [errors, setErrors] = useState<{ amount?: string; page?: string }>({});
  const inputRef = useRef<HTMLInputElement>(null);
  // One key per visit, so a double tap or a retry after a lost response starts setup once.
  const key = useRef(newKey());

  const tooLow = `The lowest Meta allows for this ad account is ${formatMoney(budget.min_cents, f)} a week.`;
  const text = display(plain, f);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el && caretNext.current !== null && document.activeElement === el) {
      el.setSelectionRange(caretNext.current, caretNext.current);
    }
    caretNext.current = null;
  });

  const accept = (next: { plain: string; caret: number }) => {
    caretNext.current = next.caret;
    setPlain(next.plain);
    if (errors.amount) setErrors({ ...errors, amount: undefined });
  };

  // Backspace or Delete next to a grouping separator removes the digit beside it, not the separator.
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const at = el.selectionStart ?? 0;
    if (at !== el.selectionEnd) return;
    if (e.key === "Backspace" && at > 0 && el.value[at - 1] === f.group) el.setSelectionRange(at - 1, at - 1);
    if (e.key === "Delete" && el.value[at] === f.group) el.setSelectionRange(at + 1, at + 1);
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const pasted = plainFromPaste(e.clipboardData.getData("text"), f);
    const before = el.value.slice(0, start);
    const after = el.value.slice(end);
    // Paste into an empty or fully selected field: take the pasted amount as it is.
    if (!before && !after) return accept({ plain: pasted, caret: display(pasted, f).length });
    const raw = before + display(pasted, f) + after;
    accept(applyEdit(raw, start + display(pasted, f).length, f, null));
  };

  /** The screen is out of date: open the one for the current step. */
  const reopen = async () => {
    const res = await api<{ onboarding: { step: Step } }>("/v1/me");
    router.replace(res.ok ? STEP_PATH[res.data.onboarding.step] : "/login?error=not_signed_in");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const minor = toMinor(plain, f.digits);
    if (!minor) {
      setErrors({ amount: plain ? "Enter an amount more than 0." : "Enter an amount, like 100." });
      return inputRef.current?.focus();
    }
    if (minor < budget.min_cents) {
      setErrors({ amount: tooLow });
      return inputRef.current?.focus();
    }
    setBusy("save");
    const res = await api<{ step: Step }>("/v1/budget", {
      method: "PUT",
      body: { weekly_amount_cents: minor },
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
      return router.push(STEP_PATH[res.data.step]);
    }
    setBusy(null);
    if (res.error.code === "wrong_step") return reopen();
    setErrors({ page: res.error.message });
  };

  const signEl = (
    <span className={s.moneySign} aria-hidden="true">
      {f.sign}
    </span>
  );

  return (
    <>
      {me.onboarding.can_go_back && (
        <button type="button" className={s.back} onClick={goBack} disabled={busy !== null}>
          <ArrowLeft />
          Back
        </button>
      )}
      <h1 className={`serif ${a.title}`}>Your weekly ad budget</h1>
      <p className={a.lead}>{LEAD}</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <div className={a.field}>
          <label className={a.label} htmlFor="weekly-budget">
            Weekly spend on Meta ads
            <span className="sr-only">, in {f.name}</span>
          </label>
          <div className={s.money} data-invalid={errors.amount ? true : undefined}>
            {!f.signAfter && signEl}
            <input
              ref={inputRef}
              id="weekly-budget"
              className={s.moneyInput}
              value={text}
              onChange={(e) => {
                const el = e.target;
                const caret = el.selectionStart ?? el.value.length;
                // A "." or "," just typed is the decimal separator, whichever one the keypad has.
                // Some keyboards insert several characters at once, so take the last one in what was inserted.
                const typed = (e.nativeEvent as InputEvent).data ?? "";
                const sep = Math.max(typed.lastIndexOf("."), typed.lastIndexOf(","));
                const typedAt = sep >= 0 ? caret - typed.length + sep : null;
                accept(applyEdit(el.value, caret, f, typedAt));
              }}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              inputMode={f.digits === 0 ? "numeric" : "decimal"}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? "weekly-budget-error" : undefined}
            />
            {f.signAfter && signEl}
            <span className={s.moneyUnit} aria-hidden="true">
              a week
            </span>
          </div>
          {errors.amount && (
            <p id="weekly-budget-error" className={a.fieldError}>
              {errors.amount}
            </p>
          )}
        </div>
        <div className={s.does}>
          <p className={s.doesTitle}>What this money does</p>
          <ul>
            {DOES.map((line) => (
              <li key={line}>
                <Check size={16} />
                <span>{line}</span>
              </li>
            ))}
          </ul>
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
      <p className={`${s.note} ${s.budgetNote}`}>Meta charges your card directly for ads. You can change this any time.</p>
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
