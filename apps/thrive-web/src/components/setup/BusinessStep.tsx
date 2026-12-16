"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, load, preload } from "@/lib/api";
import { rememberStep, STEP_PATH, useMe, type Me, type Step } from "@/lib/session";
import { AlertCircle, ArrowLeft, Check, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
import { StepLoading } from "./StepLoading";

interface CheckLine {
  key: string;
  label: string;
  state: "pending" | "running" | "done";
}

interface Place {
  id: string;
  kind: string;
  name: string;
  label: string;
  detail: string;
  confidence: "low" | "medium" | "high";
  checked: boolean;
  source: "lookup" | "user";
}

interface Lookup {
  status: "running" | "done" | "empty" | "failed";
  attempt: number;
  checks: CheckLine[];
  places: Place[];
}

const POLL_MS = 2000;

/** A single link or phone number goes straight in as a place; anything else is searched for. */
function looksLikePlace(text: string): boolean {
  const v = text.trim();
  if (/\s/.test(v.replace(/[\s()-]/g, "")) || v.split(/\s+/).length > 4) return false;
  return /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v) || /^\+?[\d\s().-]{7,20}$/.test(v);
}

export function BusinessStep() {
  const me = useMe((step) => step === "business");
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [name, setName] = useState("");
  const [presence, setPresence] = useState("");
  const [lookupId, setLookupId] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [pollError, setPollError] = useState<string | null>(null);
  // True after a search starts here; false when resuming one, which shows the placeholder until its state arrives.
  const [justStarted, setJustStarted] = useState(false);

  // Resume: what they typed and the latest lookup, if any.
  useEffect(() => {
    if (!me) return;
    void load<{ business: { name: string; presence: string | null } | null; lookup_id: string | null }>("/v1/business").then((res) => {
      if (res.ok && res.data.business) {
        setName(res.data.business.name);
        setPresence(res.data.business.presence ?? "");
        setLookupId(res.data.lookup_id);
      }
      setReady(true);
    });
  }, [me]);

  const poll = useCallback(
    async (id: string) => {
      const res = await api<Lookup>(`/v1/business/lookups/${id}`);
      if (!res.ok) {
        if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
        else setPollError(res.error.message);
        return null;
      }
      setPollError(null);
      setLookup(res.data);
      if (res.data.status !== "running") setPlaces(res.data.places);
      return res.data;
    },
    [router],
  );

  useEffect(() => {
    if (!lookupId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const data = await poll(lookupId);
      if (live && (!data || data.status === "running")) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [lookupId, poll]);

  // Fetch the next screen's code now, so Looks right opens it straight away.
  useEffect(() => router.prefetch(STEP_PATH.budget), [router]);

  const started = (id: string) => {
    setJustStarted(true);
    setLookup(null);
    setLookupId(id);
  };

  if (!me || !ready) return <StepLoading />;

  if (!lookupId) {
    return <InputView name={name} presence={presence} setName={setName} setPresence={setPresence} onStarted={started} me={me} />;
  }

  if (!lookup && !justStarted && !pollError) return <StepLoading />;

  if (!lookup || lookup.status === "running") {
    return <SearchView lookup={lookup} error={pollError} />;
  }

  if (places.length) {
    return <PlacesView lookupId={lookupId} places={places} setPlaces={setPlaces} onStarted={started} me={me} />;
  }

  if (lookup.status === "failed") {
    return (
      <FailedView
        onRetry={async () => {
          const res = await api<{ lookup_id: string }>("/v1/business", { method: "POST", body: { name, presence } });
          if (res.ok) started(res.data.lookup_id);
          return res.ok ? null : res.error.message;
        }}
        onEdit={() => {
          setLookupId(null);
          setLookup(null);
        }}
      />
    );
  }

  if (lookup.attempt < 2) return <EmptyView lookupId={lookupId} onStarted={started} onAdded={(p) => setPlaces([p])} />;
  return <UseWordsView me={me} onAdded={(p) => setPlaces([p])} />;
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

function BusyLabel({ busy, idle, working }: { busy: boolean; idle: string; working: string }) {
  return busy ? (
    <>
      <Spinner />
      {working}
    </>
  ) : (
    <>{idle}</>
  );
}

function InputView({
  name,
  presence,
  setName,
  setPresence,
  onStarted,
  me,
}: {
  name: string;
  presence: string;
  setName: (v: string) => void;
  setPresence: (v: string) => void;
  onStarted: (id: string) => void;
  me: Me;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"find" | "back" | null>(null);
  const [errors, setErrors] = useState<{ name?: string; presence?: string; page?: string }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const presenceRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const next = {
      name: name.trim() ? undefined : "Enter your business name.",
      presence: presence.trim().length >= 3 ? undefined : "Enter your website, Instagram, or phone number.",
    };
    setErrors(next);
    if (next.name) return nameRef.current?.focus();
    if (next.presence) return presenceRef.current?.focus();
    setBusy("find");
    const res = await api<{ lookup_id: string }>("/v1/business", { method: "POST", body: { name: name.trim(), presence: presence.trim() } });
    if (res.ok) return onStarted(res.data.lookup_id);
    setBusy(null);
    if (res.error.code === "wrong_step") return router.replace(STEP_PATH[me.onboarding.step]);
    if (res.error.code === "lookup_running" && "lookup_id" in res.error) return onStarted(String(res.error.lookup_id));
    if (res.error.field === "name") setErrors({ name: res.error.message });
    else if (res.error.field === "presence") setErrors({ presence: res.error.message });
    else setErrors({ page: res.error.message });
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
    setErrors({ page: res.error.message });
  };

  return (
    <>
      {me.onboarding.can_go_back && (
        <button type="button" className={s.back} onClick={goBack} disabled={busy !== null}>
          <ArrowLeft />
          Back
        </button>
      )}
      <h1 className={`serif ${a.title}`}>Tell us who you are</h1>
      <p className={a.lead}>We’ll look up the rest online, so you don’t have to.</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <div className={a.field}>
          <label className={a.label} htmlFor="business-name">
            Business name
          </label>
          <input
            ref={nameRef}
            id="business-name"
            className={a.input}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors({ ...errors, name: undefined });
            }}
            autoComplete="organization"
            maxLength={120}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "business-name-error" : undefined}
          />
          {errors.name && (
            <p id="business-name-error" className={a.fieldError}>
              {errors.name}
            </p>
          )}
        </div>
        <div className={a.field}>
          <label className={a.label} htmlFor="business-presence">
            How do people find you online?
          </label>
          <input
            ref={presenceRef}
            id="business-presence"
            className={a.input}
            value={presence}
            onChange={(e) => {
              setPresence(e.target.value);
              if (errors.presence) setErrors({ ...errors, presence: undefined });
            }}
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={300}
            aria-invalid={errors.presence ? true : undefined}
            aria-describedby={errors.presence ? "business-presence-error business-presence-hint" : "business-presence-hint"}
          />
          {errors.presence && (
            <p id="business-presence-error" className={a.fieldError}>
              {errors.presence}
            </p>
          )}
          <span id="business-presence-hint" className={s.hint}>
            Your website, Instagram, or the phone or WhatsApp number people order from.
          </span>
        </div>
        {errors.page && <ErrorLine message={errors.page} />}
        <button type="submit" className={a.primary} aria-busy={busy === "find"}>
          <BusyLabel busy={busy === "find"} idle="Find my business" working="Starting…" />
        </button>
      </form>
    </>
  );
}

function SearchView({ lookup, error }: { lookup: Lookup | null; error: string | null }) {
  const checks = lookup?.checks ?? [];
  return (
    <>
      <h1 className={`serif ${a.title}`}>Looking you up</h1>
      <ul className={s.progress} aria-live="polite">
        {checks.map((c) => (
          <li key={c.key} data-state={c.state}>
            {c.state === "done" ? (
              <span className={s.tick}>
                <Check size={16} />
              </span>
            ) : (
              <span className={c.state === "running" ? s.ring : s.ringIdle} />
            )}
            <span>
              {c.label}
              {c.state === "done" && <span className="visually-hidden"> (done)</span>}
            </span>
          </li>
        ))}
      </ul>
      {error && <ErrorLine message={error} />}
      <p className={s.note} style={{ marginTop: 24 }}>
        You can leave this page. We’ll keep going.
      </p>
    </>
  );
}

function PlacesView({
  lookupId,
  places,
  setPlaces,
  onStarted,
  me,
}: {
  lookupId: string;
  places: Place[];
  setPlaces: (p: Place[]) => void;
  onStarted: (id: string) => void;
  me: Me;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const checked = places.filter((p) => p.checked).length;
  const unsure = places.filter((p) => p.confidence === "low").length;

  const toggle = (id: string) => {
    setError(null);
    setPlaces(places.map((p) => (p.id === id ? { ...p, checked: !p.checked } : p)));
  };

  const save = async () => {
    if (busy) return;
    if (!checked) return setError("Keep at least one place where people can buy from you.");
    setBusy(true);
    setError(null);
    const res = await api<{ step: string }>("/v1/business/places", {
      method: "PUT",
      body: { places: places.map((p) => ({ id: p.id, checked: p.checked })) },
    });
    if (res.ok) {
      rememberStep("budget");
      preload("/v1/budget");
      return router.push(STEP_PATH.budget);
    }
    setBusy(false);
    if (res.error.code === "wrong_step") router.replace(STEP_PATH[me.onboarding.step]);
    else setError(res.error.message);
  };

  return (
    <>
      <h1 className={`serif ${a.title}`}>Where you sell</h1>
      <p className={a.lead}>
        {places.every((p) => p.source === "user")
          ? "Here’s where customers can buy from you. Add any other places you sell."
          : `${places.length > 5 ? `We found ${places.length} places` : "We found these places"} where customers can buy from you. Uncheck any that are wrong.`}
      </p>
      {places.length > 5 && (
        <p className={s.count} style={{ marginBottom: 24 }}>
          {checked} checked{unsure ? ` · ${unsure} not sure` : ""}
        </p>
      )}
      <div className={a.fields}>
        <ul className={s.places}>
          {places.map((p) => (
            <li key={p.id}>
              <label className={s.place}>
                <span className={s.box}>
                  <input type="checkbox" checked={p.checked} onChange={() => toggle(p.id)} />
                  {p.checked && <Check />}
                </span>
                <span className={s.placeText}>
                  <strong>{p.name}</strong>
                  <span title={p.detail}>{p.detail}</span>
                </span>
                <span className={s.placeLabel}>{p.confidence === "low" ? "Not sure" : p.label}</span>
              </label>
            </li>
          ))}
        </ul>
        {/* The link and "Looks right" keep their space while the box is open, so nothing on the page moves. */}
        <div className={s.addArea} data-open={adding || undefined}>
          <button
            type="button"
            className={`${a.link} ${s.addLink}`}
            onClick={() => {
              setError(null);
              setAdding(true);
            }}
            style={adding ? { visibility: "hidden" } : undefined}
            aria-hidden={adding || undefined}
            tabIndex={adding ? -1 : undefined}
          >
            + Add a place we missed
          </button>
          {!adding && error && <ErrorLine message={error} />}
          <button
            type="button"
            className={a.primary}
            onClick={save}
            aria-busy={busy}
            style={adding ? { visibility: "hidden" } : undefined}
            aria-hidden={adding || undefined}
            tabIndex={adding ? -1 : undefined}
          >
            <BusyLabel busy={busy} idle="Looks right" working="Saving…" />
          </button>
          {adding && (
            <div className={s.addOverlay}>
              <MissedPanel
                label="What did we miss?"
                placeholder="For example: we also sell at the Saturday farmers market."
                lookupId={lookupId}
                onCancel={() => setAdding(false)}
                onStarted={onStarted}
                overlay
                onAdded={(place) => {
                  setAdding(false);
                  setPlaces(places.some((p) => p.id === place.id) ? places.map((p) => (p.id === place.id ? place : p)) : [...places, place]);
                }}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** Text box for places we missed: a link or number is added at once, anything else is searched for. */
function MissedPanel({
  label,
  placeholder,
  lookupId,
  onStarted,
  onAdded,
  onCancel,
  tall,
  primary,
  overlay,
}: {
  label: string;
  placeholder: string;
  lookupId: string;
  onStarted: (id: string) => void;
  onAdded: (p: Place) => void;
  onCancel?: () => void;
  tall?: boolean;
  primary?: boolean;
  /** Drawn over "Where you sell": no top padding, shorter box, filled Search button. */
  overlay?: boolean;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const direct = looksLikePlace(text);
  const idle = direct ? "Add this" : "Search for these";
  const working = direct ? "Checking…" : "Starting…";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const v = text.trim();
    if (!v) return setError("Tell us where customers buy from you.");
    setBusy(true);
    setError(null);
    if (direct) {
      const res = await api<{ place: Place }>("/v1/business/places", { method: "POST", body: { value: v } });
      setBusy(false);
      if (res.ok) return onAdded(res.data.place);
      return setError(res.error.message);
    }
    const res = await api<{ lookup_id: string }>(`/v1/business/lookups/${lookupId}/hint`, { method: "POST", body: { text: v } });
    if (res.ok) return onStarted(res.data.lookup_id);
    setBusy(false);
    setError(res.error.message);
  };

  return (
    <form className={a.fields} style={{ gap: 8, paddingTop: primary || overlay ? 0 : 12 }} onSubmit={submit} noValidate>
      <label className={a.label} htmlFor="missed">
        {label}
      </label>
      <textarea
        id="missed"
        className={`${s.textarea} ${tall ? s.tall : ""} ${overlay ? s.short : ""}`}
        value={text}
        placeholder={placeholder}
        maxLength={500}
        autoFocus={!primary}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "missed-error" : undefined}
      />
      {error && (
        <p id="missed-error" className={a.fieldError}>
          {error}
        </p>
      )}
      {primary ? (
        <button type="submit" className={a.primary} style={{ marginTop: 8 }} aria-busy={busy}>
          <BusyLabel busy={busy} idle={idle} working={working} />
        </button>
      ) : (
        <div className={s.inlineActions}>
          <button type="submit" className={overlay ? s.pill : s.outline} aria-busy={busy}>
            <BusyLabel busy={busy} idle={idle} working={working} />
          </button>
          {onCancel && (
            <button type="button" className={s.textButton} onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      )}
    </form>
  );
}

function EmptyView({ lookupId, onStarted, onAdded }: { lookupId: string; onStarted: (id: string) => void; onAdded: (p: Place) => void }) {
  return (
    <>
      <h1 className={`serif ${a.title}`}>Where you sell</h1>
      <p className={a.lead}>We couldn’t find where customers buy from you. Tell us and we’ll look again.</p>
      <MissedPanel
        label="Where do customers buy from you?"
        placeholder="For example: our website, DoorDash, or orders by WhatsApp at (973) 555-0142."
        lookupId={lookupId}
        onStarted={onStarted}
        onAdded={onAdded}
        tall
        primary
      />
    </>
  );
}

function UseWordsView({ me, onAdded }: { me: Me; onAdded: (p: Place) => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState<"add" | "help" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [helpError, setHelpError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (value.trim().length < 3) return setError("Paste a link or phone number.");
    setBusy("add");
    setError(null);
    const res = await api<{ place: Place }>("/v1/business/places", { method: "POST", body: { value: value.trim() } });
    setBusy(null);
    if (res.ok) onAdded(res.data.place);
    else setError(res.error.message);
  };

  const askForHelp = async () => {
    if (busy) return;
    setBusy("help");
    setHelpError(null);
    const res = await api<{ id: string }>("/v1/support/requests", { method: "POST", body: { reason: "no_online_presence" } });
    setBusy(null);
    if (res.ok) setAsked(true);
    else setHelpError(res.error.message);
  };

  return (
    <>
      <h1 className={`serif ${a.title}`}>We need a place where people can buy</h1>
      <p className={a.lead}>Ads have to send people somewhere to order or book. We couldn’t find one for your business.</p>
      <div className={a.fields}>
        <div className={s.works}>
          <strong>What works</strong>
          <span>A website, delivery app or booking page. Or a phone or WhatsApp number where people order.</span>
        </div>
        <form className={a.fields} onSubmit={add} noValidate>
          <div className={a.field}>
            <label className={a.label} htmlFor="place-value">
              Paste a link or phone number
            </label>
            <input
              id="place-value"
              className={a.input}
              value={value}
              placeholder="yourbusiness.com or (973) 555-0142"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={500}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "place-value-error" : undefined}
            />
            {error && (
              <p id="place-value-error" className={a.fieldError}>
                {error}
              </p>
            )}
          </div>
          <button type="submit" className={a.primary} aria-busy={busy === "add"}>
            <BusyLabel busy={busy === "add"} idle="Try this" working="Checking…" />
          </button>
        </form>
        <div className={s.or}>or</div>
        {asked ? (
          <div className={s.done} role="status">
            <Check size={16} />
            <span>
              Got it. We’ll email you at <strong>{me.user.email}</strong> to help you get set up.
            </span>
          </div>
        ) : (
          <>
            <button type="button" className={s.secondary} onClick={askForHelp} aria-busy={busy === "help"}>
              <BusyLabel busy={busy === "help"} idle="Have someone from Thrive reach out" working="Sending…" />
            </button>
            {helpError && <ErrorLine message={helpError} />}
            <p className={s.small}>We’ll email you at {me.user.email} to help you get set up.</p>
          </>
        )}
      </div>
    </>
  );
}

function FailedView({ onRetry, onEdit }: { onRetry: () => Promise<string | null>; onEdit: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <h1 className={`serif ${a.title}`}>Looking you up</h1>
      <div className={a.fields}>
        <ErrorLine message={error ?? "We couldn’t finish looking you up. This is on our side."} />
        <button
          type="button"
          className={a.primary}
          aria-busy={busy}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            const problem = await onRetry();
            setBusy(false);
            setError(problem);
          }}
        >
          <BusyLabel busy={busy} idle="Try again" working="Starting…" />
        </button>
      </div>
      <p className={a.alt}>
        Typed something wrong?{" "}
        <button type="button" className={a.link} onClick={onEdit}>
          Change your details
        </button>
      </p>
    </>
  );
}
