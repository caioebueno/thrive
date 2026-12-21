"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { AlertCircle, Spinner } from "./icons";
import s from "./team.module.css";

/**
 * Staging and local only (the API says so in /team/me and refuses on production): wipes every owner account so
 * onboarding can be tested again. Asks for RESET to be typed first.
 */
export function ResetData({ environment, onDone }: { environment: string; onDone: (deleted: number) => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const where = environment === "local" ? "this local database" : "the staging database";

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      input.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  const close = () => {
    if (busy) return;
    setOpen(false);
    setTyped("");
    setError(null);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim() !== "RESET" || busy) return;
    setBusy(true);
    setError(null);
    const res = await api<{ deleted_accounts: number }>("/v1/team/admin/reset-data", { method: "POST", body: { confirm: "RESET" } });
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    setOpen(false);
    setTyped("");
    onDone(res.data.deleted_accounts);
  };

  return (
    <>
      <button type="button" className={s.dangerOutline} onClick={() => setOpen(true)}>
        Reset data
      </button>
      <dialog ref={dialog} className={s.dialog} aria-labelledby={`${id}-title`} onCancel={(e) => (e.preventDefault(), close())}>
        <form onSubmit={onSubmit} className={s.dialogBody}>
          <h2 id={`${id}-title`} className={`serif ${s.dialogTitle}`}>
            Reset all data?
          </h2>
          <p className={s.dialogText}>
            This deletes every owner account in {where}: their businesses, places, crawls, Meta connections, budgets and
            setups. You stay signed in. It can’t be undone.
          </p>
          <div className={s.field}>
            <label htmlFor={id} className={s.label}>
              Type RESET to confirm
            </label>
            <input
              ref={input}
              id={id}
              className={s.input}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={busy}
            />
          </div>
          {error && (
            <p className={s.error} role="alert">
              <AlertCircle /> {error}
            </p>
          )}
          <div className={s.dialogActions}>
            <button type="button" className={s.secondary} onClick={close} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className={s.danger} disabled={typed.trim() !== "RESET" || busy} aria-busy={busy}>
              {busy && <Spinner />}
              {busy ? "Deleting…" : "Delete all data"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
