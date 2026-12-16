"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { AlertCircle, Check, ExternalLink, Globe, MessageCircle, Phone, Plus, ThriveTile, X } from "../icons";
import type { FoundPlace, Settings, SettingsPlace } from "./types";
import { Spin, useDismiss, useFlash } from "./ui";
import s from "./settings.module.css";

export function BusinessSection({
  settings,
  onName,
  onPlaces,
}: {
  settings: Settings;
  onName: (name: string) => void;
  onPlaces: (places: SettingsPlace[]) => void;
}) {
  return (
    <section className={s.section} aria-labelledby="biz-h">
      <h2 id="biz-h" className={s.h2}>
        Your business
      </h2>
      <NameRow name={settings.business.name} onSaved={onName} />
      <Places places={settings.places} onPlaces={onPlaces} />
    </section>
  );
}

function NameRow({ name, onSaved }: { name: string; onSaved: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, flash] = useFlash();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  const cancel = () => {
    setEditing(false);
    setValue(name);
    setError(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const next = value.trim();
    if (!next) {
      setError("Add your business name");
      return input.current?.focus();
    }
    if (next === name) return cancel();
    setBusy(true);
    const res = await api<{ name: string }>("/v1/settings/business", { method: "PUT", body: { name: next } });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message);
      return input.current?.focus();
    }
    onSaved(res.data.name);
    setEditing(false);
    setError(null);
    flash();
  };

  return (
    <form className={s.nameRow} onSubmit={save} noValidate>
      <ThriveTile />
      <div className={s.nameText}>
        {error ? (
          <span className={`${s.small} ${s.err}`} id="name-err" role="alert" style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <AlertCircle /> {error}
          </span>
        ) : (
          <label className={s.small} htmlFor="biz-name">
            Name
          </label>
        )}
        {editing ? (
          <input
            id="biz-name"
            ref={input}
            className={`${s.fld} ${s.nameInput}`}
            value={value}
            maxLength={120}
            aria-invalid={!!error}
            aria-describedby={error ? "name-err" : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => e.key === "Escape" && cancel()}
            disabled={busy}
          />
        ) : (
          <span className={`${s.ttl} ${s.big}`} id="biz-name">
            {name}
          </span>
        )}
      </div>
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
          <button
            type="button"
            className={s.lk}
            onClick={() => {
              setValue(name);
              setEditing(true);
            }}
          >
            Edit name
          </button>
        </div>
      )}
    </form>
  );
}

function PlaceIcon({ kind }: { kind: string }) {
  if (kind === "website") return <Globe />;
  if (kind === "phone") return <Phone />;
  if (kind === "messaging" || kind === "whatsapp" || kind === "social_profile") return <MessageCircle />;
  return <ExternalLink />;
}

async function setListed(places: { id: string; listed: boolean }[]) {
  return api<{ places: SettingsPlace[] }>("/v1/settings/places", { method: "PUT", body: { places } });
}

function Places({ places, onPlaces }: { places: SettingsPlace[]; onPlaces: (p: SettingsPlace[]) => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [toast, setToast] = useState<SettingsPlace | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const freshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (freshTimer.current) clearTimeout(freshTimer.current);
    },
    [],
  );

  const remove = async (p: SettingsPlace) => {
    setError(null);
    const res = await setListed([{ id: p.id, listed: false }]);
    if (!res.ok) return setError(res.error.message);
    setConfirming(null);
    onPlaces(res.data.places);
    setToast(p);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };

  const undo = async () => {
    if (!toast) return;
    const p = toast;
    setToast(null);
    const res = await setListed([{ id: p.id, listed: true }]);
    if (!res.ok) return setError(res.error.message);
    onPlaces(res.data.places);
  };

  const added = (next: SettingsPlace[], ids: string[]) => {
    onPlaces(next);
    setFresh(new Set(ids));
    if (freshTimer.current) clearTimeout(freshTimer.current);
    freshTimer.current = setTimeout(() => setFresh(new Set()), 4000);
  };

  return (
    <div className={s.places}>
      <div className={s.placesHead}>
        <span className={s.strong}>Where you sell</span>
        <span className={s.small}>Your ads send people here to order.</span>
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {places.map((p) => (
          <li key={p.id} className={s.anchor}>
            <div className={`${s.pr} ${fresh.has(p.id) ? s.prNew : ""}`}>
              <span className={s.tile}>
                <PlaceIcon kind={p.kind} />
              </span>
              <span className={s.prText}>
                <span className={s.optName}>{p.name}</span>
                {p.detail && <span className={s.small}>{p.detail}</span>}
              </span>
              {fresh.has(p.id) && <span className={s.added}>Added</span>}
              <button
                type="button"
                className={s.x}
                aria-label={`Remove ${p.name}`}
                title="Remove"
                aria-expanded={confirming === p.id}
                onClick={() => {
                  setError(null);
                  setConfirming(confirming === p.id ? null : p.id);
                }}
              >
                <X />
              </button>
            </div>
            {confirming === p.id && (
              <RemoveConfirm
                place={p}
                only={places.length === 1}
                error={error}
                onRemove={() => remove(p)}
                onKeep={() => setConfirming(null)}
              />
            )}
          </li>
        ))}
      </ul>
      {error && !confirming && (
        <p className={`${s.note} ${s.err}`} role="alert" style={{ marginTop: 12 }}>
          <AlertCircle /> {error}
        </p>
      )}
      <AddPlace onAdded={added} />
      {toast && (
        <div className={s.toast} role="status">
          <span>{toast.name} removed</span>
          <button type="button" className={s.undo} onClick={undo}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}

function RemoveConfirm({
  place,
  only,
  error,
  onRemove,
  onKeep,
}: {
  place: SettingsPlace;
  only: boolean;
  error: string | null;
  onRemove: () => Promise<void>;
  onKeep: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  useDismiss(ref, true, onKeep);
  const go = async () => {
    setBusy(true);
    await onRemove();
    setBusy(false);
  };
  if (only) {
    return (
      <div className={`${s.pop} ${s.popPlace}`} role="dialog" aria-label="Your only place" ref={ref}>
        <div className={s.popTitle}>
          <span>This is your only place</span>
          <span className={s.small}>Your ads need somewhere to send people. Add another place first, then remove this one.</span>
        </div>
        <div className={s.row}>
          <button type="button" className={`${s.b} ${s.bq}`} onClick={onKeep} autoFocus>
            Keep it
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className={`${s.pop} ${s.popPlace}`} role="dialog" aria-label={`Remove ${place.name}`} ref={ref}>
      <div className={s.popTitle}>
        <span>Remove {place.name}?</span>
        <span className={s.small}>Your ads will stop sending people to {place.detail || place.name}.</span>
      </div>
      {error && (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {error}
        </p>
      )}
      <div className={s.row}>
        <button type="button" className={`${s.b} ${s.br}`} onClick={go} disabled={busy}>
          {busy ? (
            <>
              <Spin /> Removing
            </>
          ) : (
            `Remove ${place.name}`
          )}
        </button>
        <button type="button" className={`${s.b} ${s.bq}`} onClick={onKeep} disabled={busy} autoFocus>
          Keep it
        </button>
      </div>
    </div>
  );
}

type AddState =
  | { at: "closed" }
  | { at: "write"; error?: string }
  | { at: "looking"; id: string | null }
  | { at: "none" }
  | { at: "found"; found: FoundPlace[]; picked: Set<string> };

function AddPlace({ onAdded }: { onAdded: (places: SettingsPlace[], ids: string[]) => void }) {
  const [state, setState] = useState<AddState>({ at: "closed" });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const open = state.at !== "closed";
  useDismiss(ref, open && state.at !== "looking", () => setState({ at: "closed" }));

  const show = (found: FoundPlace[]) => {
    if (found.length === 0) return setState({ at: "none" });
    setState({ at: "found", found, picked: new Set(found.filter((f) => !f.listed).map((f) => f.id)) });
  };

  // Poll the lookup while it runs.
  const lookingId = state.at === "looking" ? state.id : null;
  useEffect(() => {
    if (!lookingId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const res = await api<{ status: "running" | "done"; found: FoundPlace[] }>(`/v1/settings/places/find/${lookingId}`);
      if (!live) return;
      if (!res.ok) return setState({ at: "write", error: res.error.message });
      if (res.data.status === "done") return show(res.data.found);
      timer = setTimeout(tick, 1500);
    };
    timer = setTimeout(tick, 1200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [lookingId]);

  const find = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) return setState({ at: "write", error: "Tell us where people can order." });
    setState({ at: "looking", id: null });
    const res = await api<{ status: "running" | "done"; lookup_id?: string; found?: FoundPlace[] }>("/v1/settings/places/find", {
      method: "POST",
      body: { text: text.trim() },
    });
    if (!res.ok) return setState({ at: "write", error: res.error.message });
    if (res.data.status === "done") return show(res.data.found ?? []);
    setState({ at: "looking", id: res.data.lookup_id! });
  };

  const add = async () => {
    if (state.at !== "found" || state.picked.size === 0) return;
    setBusy(true);
    const ids = [...state.picked];
    const res = await setListed(ids.map((id) => ({ id, listed: true })));
    setBusy(false);
    if (!res.ok) return setState({ at: "write", error: res.error.message });
    onAdded(res.data.places, ids);
    setText("");
    setState({ at: "closed" });
  };

  const n = state.at === "found" ? state.picked.size : 0;

  return (
    <div className={s.addRow}>
      <div className={s.addAnchor} ref={ref}>
        <button
          type="button"
          className={`${s.b} ${s.bq} ${s.addBtn}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setState(open ? { at: "closed" } : { at: "write" })}
        >
          <Plus /> Add a place
        </button>
        {open && (
          <div className={`${s.pop} ${s.popAdd}`} role="dialog" aria-label="Add a place">
            {(state.at === "write" || state.at === "looking" || state.at === "none") && (
              <form onSubmit={find} style={{ display: "flex", flexDirection: "column", gap: 12 }} noValidate>
                <label className={s.label} htmlFor="add-place">
                  Where else can people order?
                </label>
                <textarea
                  id="add-place"
                  className={`${s.fld} ${s.ta}`}
                  placeholder="For example: we're on Uber Eats, or WhatsApp us at…"
                  value={text}
                  maxLength={500}
                  autoFocus
                  readOnly={state.at === "looking"}
                  aria-invalid={state.at === "write" && !!state.error}
                  aria-describedby="add-help"
                  onChange={(e) => {
                    setText(e.target.value);
                    if (state.at === "write" && state.error) setState({ at: "write" });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) find();
                  }}
                />
                {state.at === "looking" ? (
                  <p className={s.note} role="status">
                    <Spin green /> Looking for it online…
                  </p>
                ) : state.at === "none" ? (
                  <p className={s.note} role="status" id="add-help">
                    <AlertCircle color="currentColor" /> We couldn’t find that online. Add a detail, like the app name, a link or the
                    town.
                  </p>
                ) : state.error ? (
                  <p className={`${s.note} ${s.err}`} role="alert" id="add-help">
                    <AlertCircle /> {state.error}
                  </p>
                ) : (
                  <p className={s.small} id="add-help" style={{ margin: 0 }}>
                    Write it any way you like. An app name, a link, WhatsApp or a phone number all work.
                  </p>
                )}
                {state.at !== "looking" && (
                  <div className={s.row}>
                    <button type="submit" className={`${s.b} ${s.bp}`}>
                      {state.at === "none" ? "Try again" : "Find it"}
                    </button>
                    <button type="button" className={`${s.b} ${s.bq}`} onClick={() => setState({ at: "closed" })}>
                      Cancel
                    </button>
                  </div>
                )}
              </form>
            )}
            {state.at === "found" && (
              <>
                <div className={s.popTitle}>
                  <span>
                    We found {state.found.length} {state.found.length === 1 ? "place" : "places"}
                  </span>
                  <span className={s.small}>Pick the ones that are yours.</span>
                </div>
                <div className={s.opts}>
                  {state.found.map((f) => {
                    const on = state.picked.has(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className={s.chk}
                        aria-pressed={f.listed ? undefined : on}
                        disabled={f.listed}
                        onClick={() => {
                          const picked = new Set(state.picked);
                          if (on) picked.delete(f.id);
                          else picked.add(f.id);
                          setState({ ...state, picked });
                        }}
                      >
                        <span className={s.box} aria-hidden="true">
                          {on && <Check size={12} />}
                        </span>
                        <span className={s.smallTile}>
                          <PlaceIcon kind={f.kind} />
                        </span>
                        <span className={s.prText}>
                          <span className={s.optName}>{f.name}</span>
                          <span className={s.small}>{f.listed ? "Already on your list" : f.detail}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className={s.row}>
                  <button type="button" className={`${s.b} ${s.bp}`} disabled={n === 0 || busy} onClick={add}>
                    {busy ? (
                      <>
                        <Spin /> Adding
                      </>
                    ) : (
                      `Add ${n} ${n === 1 ? "place" : "places"}`
                    )}
                  </button>
                  <button type="button" className={`${s.b} ${s.bq}`} onClick={() => setState({ at: "write" })} disabled={busy}>
                    Back
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
