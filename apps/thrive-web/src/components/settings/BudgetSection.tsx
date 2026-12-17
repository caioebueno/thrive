"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { applyEdit, display, formatMoney, fromMinor, moneyFormat, plainFromPaste, toMinor } from "@/lib/money";
import { AlertCircle, Check } from "../icons";
import type { Settings } from "./types";
import { Spin, useFlash } from "./ui";
import s from "./settings.module.css";

/** "about $12 a day": the weekly amount over seven days, in whole units. */
function perDay(weekly: number, digits: number, f: ReturnType<typeof moneyFormat>) {
  const unit = 10 ** digits;
  return formatMoney(Math.round(weekly / 7 / unit) * unit, f);
}

/**
 * Weekly budget with Change. No spend bar or pause here yet: Thrive has no spend data to show.
 */
export function BudgetSection({
  budget,
  onSaved,
}: {
  budget: Settings["budget"];
  onSaved: (b: Settings["budget"]) => void;
}) {
  const f = useMemo(() => moneyFormat(budget.currency), [budget.currency]);
  const weekly = budget.weekly_amount_cents;
  const [editing, setEditing] = useState(false);
  const [plain, setPlain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, flash] = useFlash();
  const input = useRef<HTMLInputElement>(null);
  const caretNext = useRef<number | null>(null);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  useLayoutEffect(() => {
    const el = input.current;
    if (el && caretNext.current !== null && document.activeElement === el) el.setSelectionRange(caretNext.current, caretNext.current);
    caretNext.current = null;
  });

  const start = () => {
    setPlain(weekly === null ? "" : fromMinor(weekly, f.digits));
    setError(null);
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setError(null);
  };

  const minText = budget.min_cents !== null ? `Meta needs at least ${formatMoney(budget.min_cents, f)} a week` : null;
  const typed = toMinor(plain, f.digits);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!typed) {
      setError(plain ? "Enter an amount more than 0" : "Enter an amount, like 100");
      return input.current?.focus();
    }
    if (budget.min_cents !== null && typed < budget.min_cents) {
      setError(minText);
      return input.current?.focus();
    }
    if (typed === weekly) return cancel();
    setBusy(true);
    const res = await api<{ weekly_amount_cents: number; currency: string }>("/v1/settings/budget", {
      method: "PUT",
      body: { weekly_amount_cents: typed },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message.replace(/\.$/, ""));
      return input.current?.focus();
    }
    onSaved({ ...budget, weekly_amount_cents: res.data.weekly_amount_cents, currency: res.data.currency });
    setEditing(false);
    flash();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") return cancel();
    const el = e.currentTarget;
    const at = el.selectionStart ?? 0;
    if (at !== el.selectionEnd) return;
    if (e.key === "Backspace" && at > 0 && el.value[at - 1] === f.group) el.setSelectionRange(at - 1, at - 1);
    if (e.key === "Delete" && el.value[at] === f.group) el.setSelectionRange(at + 1, at + 1);
  };

  return (
    <section className={s.section} aria-labelledby="budget-h">
      <h2 id="budget-h" className={s.h2}>
        Budget
      </h2>
      <form className={s.budget} onSubmit={save} noValidate>
        <div className={s.budgetText}>
          <label className={s.small} htmlFor="weekly">
            Weekly budget
          </label>
          {editing ? (
            <div className={s.amountLine}>
              <span className={s.moneyWrap}>
                {!f.signAfter && <span className={s.sign} aria-hidden="true">{f.sign}</span>}
                <input
                  id="weekly"
                  ref={input}
                  className={`${s.fld} ${s.moneyInput}`}
                  value={display(plain, f)}
                  inputMode={f.digits === 0 ? "numeric" : "decimal"}
                  autoComplete="off"
                  aria-invalid={!!error}
                  aria-describedby="weekly-note"
                  disabled={busy}
                  onChange={(e) => {
                    const el = e.target;
                    const next = applyEdit(el.value, el.selectionStart ?? el.value.length, f, (el.selectionStart ?? 1) - 1);
                    caretNext.current = next.caret;
                    setPlain(next.plain);
                    if (error) setError(null);
                  }}
                  onPaste={(e) => {
                    e.preventDefault();
                    setPlain(plainFromPaste(e.clipboardData.getData("text"), f));
                    if (error) setError(null);
                  }}
                  onKeyDown={onKeyDown}
                />
              </span>
              {error ? (
                <span className={`${s.per} ${s.err}`} id="weekly-note" role="alert" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <AlertCircle /> {error}
                </span>
              ) : (
                <span className={s.per} id="weekly-note">
                  a week{typed ? ` · about ${perDay(typed, f.digits, f)} a day, from tomorrow` : ""}
                </span>
              )}
            </div>
          ) : (
            <div className={s.amountLine}>
              {weekly === null ? (
                <span className={`${s.per} ${s.needs}`}>Not set yet</span>
              ) : (
                <>
                  <span className={`${s.ttl} ${s.big}`} id="weekly">
                    {formatMoney(weekly, f)}
                  </span>
                  <span className={s.per}>a week · about {perDay(weekly, f.digits, f)} a day</span>
                </>
              )}
            </div>
          )}
        </div>
        <div className={s.budgetActions}>
          {editing ? (
            <div className={s.row}>
              <button type="submit" className={`${s.b} ${s.bp}`} disabled={busy}>
                {busy ? (
                  <>
                    <Spin /> Saving
                  </>
                ) : (
                  "Save"
                )}
              </button>
              <button type="button" className={`${s.b} ${s.bq}`} onClick={cancel} disabled={busy}>
                Cancel
              </button>
            </div>
          ) : (
            <div className={s.row}>
              {saved && (
                <span className={s.saved} role="status">
                  <Check /> Saved
                </span>
              )}
              <button type="button" className={`${s.b} ${s.bq}`} onClick={start}>
                {weekly === null ? "Set budget" : "Change"}
              </button>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}
