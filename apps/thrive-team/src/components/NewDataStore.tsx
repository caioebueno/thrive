"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { SAMPLE_OPTIONS, type DataStore } from "@/lib/dataStores";
import type { CompanyList } from "@/lib/types";
import { AlertCircle, Spinner } from "./icons";
import d from "./dataStores.module.css";
import s from "./team.module.css";

type Pick = { id: string; name: string };

/** "New data store": a dialog with name, company, domains and how many visits get a screen recording. */
export function NewDataStore({ onCreated }: { onCreated: (store: DataStore) => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [company, setCompany] = useState<Pick | null>(null);
  const [domains, setDomains] = useState("");
  const [sample, setSample] = useState(100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      nameRef.current?.focus();
    } else if (!open && el.open) el.close();
  }, [open]);

  const reset = () => {
    setName("");
    setCompany(null);
    setDomains("");
    setSample(100);
    setError(null);
  };
  const close = () => {
    if (busy) return;
    setOpen(false);
    reset();
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError({ message: "Give the data store a name.", field: "name" });
    setBusy(true);
    setError(null);
    const res = await api<{ data_store: DataStore }>("/v1/team/data-stores", {
      method: "POST",
      body: {
        name: name.trim(),
        business_id: company?.id ?? null,
        allowed_domains: domains.split(/[\n,]/).map((x) => x.trim()).filter(Boolean),
        sample_rate: sample,
      },
    });
    setBusy(false);
    if (!res.ok) return setError({ message: res.error.message, field: res.error.field });
    setOpen(false);
    reset();
    onCreated(res.data.data_store);
  };

  const fieldError = (f: string) => (error?.field === f ? error.message : null);

  return (
    <>
      <button type="button" className={s.primary} onClick={() => setOpen(true)}>
        New data store
      </button>
      <dialog ref={dialog} className={`${s.dialog} ${d.wideDialog}`} aria-labelledby={`${id}-title`} onCancel={(e) => (e.preventDefault(), close())}>
        <form onSubmit={onSubmit} className={s.dialogBody} noValidate>
          <h2 id={`${id}-title`} className={`serif ${s.dialogTitle}`}>
            New data store
          </h2>
          <p className={s.dialogText}>One per customer site. You get a key to put in the site’s code; visits show up here within seconds.</p>

          <div className={s.field}>
            <label htmlFor={`${id}-name`} className={s.label}>
              Name
            </label>
            <input
              ref={nameRef}
              id={`${id}-name`}
              className={s.input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Taco Loco website"
              maxLength={80}
              aria-invalid={fieldError("name") ? true : undefined}
              disabled={busy}
            />
            {fieldError("name") && <p className={s.fieldError}>{fieldError("name")}</p>}
          </div>

          <CompanyPicker id={`${id}-company`} value={company} onChange={setCompany} error={fieldError("business_id")} disabled={busy} />

          <div className={s.field}>
            <label htmlFor={`${id}-domains`} className={s.label}>
              Domains that may send
            </label>
            <textarea
              id={`${id}-domains`}
              className={`${s.input} ${d.textarea}`}
              value={domains}
              onChange={(e) => setDomains(e.target.value)}
              placeholder={"tacoloco.com\norder.tacoloco.com"}
              rows={3}
              aria-describedby={`${id}-domains-hint`}
              aria-invalid={fieldError("allowed_domains") ? true : undefined}
              disabled={busy}
            />
            <p id={`${id}-domains-hint`} className={d.hint}>
              One per line. Subdomains are included. Leave empty to accept any site, for testing.
            </p>
            {fieldError("allowed_domains") && <p className={s.fieldError}>{fieldError("allowed_domains")}</p>}
          </div>

          <div className={s.field}>
            <label htmlFor={`${id}-sample`} className={s.label}>
              Screen recordings
            </label>
            <select id={`${id}-sample`} className={`${s.input} ${d.select}`} value={sample} onChange={(e) => setSample(Number(e.target.value))} disabled={busy}>
              {SAMPLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className={d.hint}>Page views, clicks, scroll and conversions are saved for every visit either way.</p>
          </div>

          {error && !error.field && (
            <p className={s.error} role="alert">
              <AlertCircle /> {error.message}
            </p>
          )}
          <div className={s.dialogActions}>
            <button type="button" className={s.secondary} onClick={close} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className={s.primary} disabled={busy} aria-busy={busy}>
              {busy && <Spinner />}
              {busy ? "Creating…" : "Create data store"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** Search companies by name or owner email and pick one, or leave it empty for a site that isn't a customer's. */
function CompanyPicker({ id, value, onChange, error, disabled }: { id: string; value: Pick | null; onChange: (p: Pick | null) => void; error: string | null; disabled: boolean }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (value || q.trim().length < 2) return setResults([]);
    let live = true;
    setLoading(true);
    const t = setTimeout(() => {
      api<CompanyList>(`/v1/team/companies?${new URLSearchParams({ q: q.trim() })}`).then((res) => {
        if (!live) return;
        setLoading(false);
        setResults(res.ok ? res.data.companies.filter((c) => c.business_id && c.name).slice(0, 6).map((c) => ({ id: c.business_id!, name: c.name! })) : []);
      });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, value]);

  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.label}>
        Company <span className={s.muted}>(optional)</span>
      </label>
      {value ? (
        <div className={d.picked}>
          <span>{value.name}</span>
          <button type="button" className={s.textBtn} onClick={() => onChange(null)} disabled={disabled}>
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            id={id}
            className={s.input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by business name or owner email"
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            disabled={disabled}
          />
          {(results.length > 0 || (loading && q.trim().length >= 2)) && (
            <ul className={d.results} aria-busy={loading}>
              {results.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => onChange(r)}>
                    {r.name}
                  </button>
                </li>
              ))}
              {!loading && results.length === 0 && <li className={s.muted}>No company matches.</li>}
            </ul>
          )}
        </>
      )}
      {error && <p className={s.fieldError}>{error}</p>}
    </div>
  );
}
