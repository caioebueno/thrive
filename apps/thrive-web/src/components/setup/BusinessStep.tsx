"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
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

/** "Find your business": what the owner confirmed, as GET /v1/business returns it. */
interface Identity {
  name: string;
  description: string | null;
  city: string | null;
  category: string | null;
  website: string | null;
  logo_url: string | null;
  /** The website without https://, or the Instagram or Facebook link. */
  link: string | null;
  identified: boolean;
  presence: string | null;
}

interface IdentifySummary {
  id: string;
  status: "running" | "done" | "empty" | "failed";
  attempt: number;
  rejected: boolean;
  can_search_again: boolean;
}

interface Match {
  id: string;
  name: string;
  category: string | null;
  city: string | null;
  logo_url: string | null;
  link: string | null;
  confidence: "medium" | "high";
}

interface Identify extends IdentifySummary {
  name: string;
  description: string;
  city: string | null;
  candidates: Match[];
}

interface FindFields {
  name: string;
  description: string;
  city: string;
}

type HelpReason = "business_not_found" | "no_sales_channel";

const POLL_MS = 2000;
/** "Where you sell" searches before only "Get help from Thrive" is left. */
const SELL_TRIES = 2;

/** A single link or phone number goes straight in as a place; anything else is searched for. */
function looksLikePlace(text: string): boolean {
  const v = text.trim();
  if (/\s/.test(v.replace(/[\s()-]/g, "")) || v.split(/\s+/).length > 4) return false;
  return /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v) || /^\+?[\d\s().-]{7,20}$/.test(v);
}

/** Help asked for on this device, so a reload shows "We'll be in touch" again. */
const helpKey = (userId: string, reason: HelpReason) => `thrive.help.${userId}.${reason}`;
function helpAsked(userId: string, reason: HelpReason): boolean {
  try {
    return localStorage.getItem(helpKey(userId, reason)) === "1";
  } catch {
    return false;
  }
}

/** Polls a running search every 2 seconds until it ends. */
function usePoll<T extends { status: string }>(path: string | null, onData: (d: T) => void, onError: (m: string | null) => void) {
  const router = useRouter();
  useEffect(() => {
    if (!path) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const res = await api<T>(path);
      if (!live) return;
      if (!res.ok) {
        if (res.error.code === "not_signed_in") return router.replace("/login?error=not_signed_in");
        onError(res.error.message);
        timer = setTimeout(tick, POLL_MS);
        return;
      }
      onError(null);
      onData(res.data);
      if (res.data.status === "running") timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // onData and onError are state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, router]);
}

/**
 * Step 2, in two parts. A: find the business online (name, what they do, city) and confirm it.
 * B: how people buy from them, in their own words, then confirm where they sell. When either can't be
 * found, the owner leaves a name and phone and someone from Thrive contacts them.
 */
export function BusinessStep() {
  const me = useMe((step) => step === "business");
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [fields, setFields] = useState<FindFields>({ name: "", description: "", city: "" });
  const [identifyId, setIdentifyId] = useState<string | null>(null);
  const [identify, setIdentify] = useState<Identify | null>(null);
  const [lookupId, setLookupId] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [presence, setPresence] = useState("");
  const [pollError, setPollError] = useState<string | null>(null);
  /** A screen the owner opened by hand: edit their details, or ask for help. */
  const [view, setView] = useState<"find" | "sell" | "help" | null>(null);
  const [helpSent, setHelpSent] = useState<HelpReason | null>(null);

  // Resume: who they are, and their latest search and lookup.
  useEffect(() => {
    if (!me) return;
    void load<{ business: Identity | null; lookup_id: string | null; identify: IdentifySummary | null }>("/v1/business").then(async (res) => {
      if (res.ok) {
        const b = res.data.business?.identified ? res.data.business : null;
        setIdentity(b);
        setPresence(b?.presence ?? "");
        if (b) setFields({ name: b.name, description: b.description ?? "", city: b.city ?? "" });
        if (b) setLookupId(res.data.lookup_id);
        else if (res.data.identify) setIdentifyId(res.data.identify.id);
        const reason: HelpReason = b ? "no_sales_channel" : "business_not_found";
        if (helpAsked(me.user.id, reason)) setHelpSent(reason);
      }
      setReady(true);
    });
  }, [me]);

  usePoll<Identify>(
    identifyId && !identity ? `/v1/business/identify/${identifyId}` : null,
    (d) => {
      setIdentify(d);
      setFields((f) => (f.name ? f : { name: d.name, description: d.description, city: d.city ?? "" }));
    },
    setPollError,
  );
  usePoll<Lookup>(
    lookupId && identity ? `/v1/business/lookups/${lookupId}` : null,
    (d) => {
      setLookup(d);
      if (d.status !== "running") setPlaces(d.places);
    },
    setPollError,
  );

  // Fetch the next screen's code now, so Looks right opens it straight away.
  useEffect(() => router.prefetch(STEP_PATH.budget), [router]);

  if (!me || !ready) return <StepLoading />;

  const identifyStarted = (id: string) => {
    setView(null);
    setIdentify(null);
    setIdentifyId(id);
  };
  const lookupStarted = (id: string) => {
    setView(null);
    setLookup(null);
    setLookupId(id);
  };

  if (helpSent) return <HelpSentView reason={helpSent} />;

  // ---- A: find the business ----
  if (!identity) {
    const reason: HelpReason = "business_not_found";
    if (view === "help" || (identify && !identify.can_search_again && (identify.status === "empty" || identify.rejected))) {
      return (
        <HelpView
          reason={reason}
          me={me}
          onBack={identify?.can_search_again ? () => setView(null) : undefined}
          onSent={() => setHelpSent(reason)}
        />
      );
    }
    if (!identifyId || view === "find") {
      return <FindView fields={fields} setFields={setFields} me={me} onStarted={identifyStarted} mode="first" />;
    }
    if (!identify || identify.status === "running") {
      return <SearchView line={`Searching for ${fields.name || "your business"} online`} error={pollError} />;
    }
    if (identify.status === "failed") {
      return (
        <FailedView
          onRetry={async () => {
            const res = await startIdentify(fields);
            if (res.id) identifyStarted(res.id);
            return res.error;
          }}
          onEdit={() => setView("find")}
        />
      );
    }
    if (identify.status === "empty" || identify.rejected) {
      return (
        <FindView
          fields={fields}
          setFields={setFields}
          me={me}
          onStarted={identifyStarted}
          mode={identify.rejected ? "rejected" : "missed"}
          onHelp={() => setView("help")}
        />
      );
    }
    return (
      <MatchView
        identify={identify}
        onConfirmed={(b) => {
          setIdentity({ ...b, presence: null });
          setFields({ name: b.name, description: b.description ?? "", city: b.city ?? "" });
          setLookupId(null);
          setLookup(null);
          setView(null);
        }}
        onRejected={(summary) => setIdentify({ ...identify, ...summary })}
        onBack={() => setView("find")}
      />
    );
  }

  // ---- B: where they sell ----
  const reason: HelpReason = "no_sales_channel";
  const reidentify = () => {
    setIdentity(null);
    setIdentifyId(null);
    setIdentify(null);
    setView("find");
  };
  if (view === "find") {
    // Back from "How do people buy from you?": search for the business again.
    return <FindView fields={fields} setFields={setFields} me={me} onStarted={(id) => (reidentify(), identifyStarted(id))} mode="first" onBack={() => setView(null)} />;
  }
  if (view === "help" || (lookup && lookup.status === "empty" && lookup.attempt >= SELL_TRIES)) {
    return <HelpView reason={reason} me={me} onBack={lookup && lookup.attempt < SELL_TRIES ? () => setView(null) : undefined} onSent={() => setHelpSent(reason)} />;
  }
  if (!lookupId || view === "sell") {
    return (
      <SellAskView
        identity={identity}
        presence={presence}
        setPresence={setPresence}
        me={me}
        onStarted={lookupStarted}
        onBack={() => setView("find")}
      />
    );
  }
  if (!lookup || lookup.status === "running") {
    return <SearchView line="Finding the places where people buy from you" error={pollError} />;
  }
  if (places.length) {
    return <PlacesView lookupId={lookupId} places={places} setPlaces={setPlaces} onStarted={lookupStarted} me={me} onBack={() => setView("sell")} />;
  }
  if (lookup.status === "failed") {
    return (
      <FailedView
        onRetry={async () => {
          const res = await api<{ lookup_id: string }>("/v1/business", { method: "POST", body: { presence } });
          if (res.ok) lookupStarted(res.data.lookup_id);
          return res.ok ? null : res.error.message;
        }}
        onEdit={() => setView("sell")}
      />
    );
  }
  return <SellMissedView presence={presence} setPresence={setPresence} onStarted={lookupStarted} onHelp={() => setView("help")} onBack={() => setView("sell")} />;
}

async function startIdentify(f: FindFields): Promise<{ id: string | null; error: string | null; field?: string; code?: string }> {
  const res = await api<{ identify_id: string }>("/v1/business/identify", {
    method: "POST",
    body: { name: f.name.trim(), description: f.description.trim(), city: f.city.trim() || null },
  });
  if (res.ok) return { id: res.data.identify_id, error: null };
  if (res.error.code === "identify_running" && "identify_id" in res.error) return { id: String(res.error.identify_id), error: null };
  return { id: null, error: res.error.message, field: res.error.field, code: res.error.code };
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

function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={s.back} onClick={onClick} disabled={disabled}>
      <ArrowLeft />
      Back
    </button>
  );
}

/** Back to the step before (Facebook), from the first screen of step 2. */
function useStepBack(me: Me, onError: (m: string) => void) {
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

function TextField({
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

const FIND_COPY = {
  first: { title: "Find your business", lead: "Tell us your name and what you do. We’ll find you online.", button: "Find my business" },
  missed: { title: "We couldn’t find you", lead: "Check the spelling, or add your city.", button: "Search again" },
  rejected: { title: "Let’s try again", lead: "Check the spelling, or add your city, so we find the right one.", button: "Search again" },
} as const;

/** A1 and A4: business name, what they do and city; the same form after a miss. */
function FindView({
  fields,
  setFields,
  me,
  onStarted,
  mode,
  onHelp,
  onBack,
}: {
  fields: FindFields;
  setFields: (f: FindFields) => void;
  me: Me;
  onStarted: (id: string) => void;
  mode: keyof typeof FIND_COPY;
  onHelp?: () => void;
  onBack?: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; description?: string; city?: string; page?: string }>({});
  const back = useStepBack(me, (m) => setErrors({ page: m }));
  const nameRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLInputElement>(null);
  const copy = FIND_COPY[mode];
  const set = (k: keyof FindFields) => (v: string) => {
    setFields({ ...fields, [k]: v });
    if (errors[k]) setErrors({ ...errors, [k]: undefined });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const next = {
      name: fields.name.trim() ? undefined : "Enter your business name.",
      description: fields.description.trim().length >= 2 ? undefined : "Tell us what you do, like “nail salon”.",
    };
    setErrors(next);
    if (next.name) return nameRef.current?.focus();
    if (next.description) return descRef.current?.focus();
    setBusy(true);
    const res = await startIdentify(fields);
    if (res.id) return onStarted(res.id);
    setBusy(false);
    if (res.code === "wrong_step") return router.replace(STEP_PATH[me.onboarding.step]);
    if (res.code === "no_tries_left" && onHelp) return onHelp();
    if (res.field === "name" || res.field === "description" || res.field === "city") setErrors({ [res.field]: res.error! });
    else setErrors({ page: res.error! });
  };

  const backAction = onBack ?? back.goBack;
  return (
    <>
      {backAction && <BackButton onClick={backAction} disabled={busy || back.busy} />}
      <h1 className={`serif ${a.title}`}>{copy.title}</h1>
      <p className={a.lead}>{copy.lead}</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <TextField
          id="business-name"
          label="Business name"
          value={fields.name}
          onChange={set("name")}
          error={errors.name}
          inputRef={nameRef}
          autoComplete="organization"
          maxLength={120}
        />
        <TextField
          id="business-description"
          label="What do you do?"
          value={fields.description}
          onChange={set("description")}
          error={errors.description}
          hint={mode === "first" ? "A few words, like “nail salon” or “taco truck”." : undefined}
          inputRef={descRef}
          maxLength={120}
        />
        <TextField
          id="business-city"
          label="City"
          optional
          value={fields.city}
          onChange={set("city")}
          error={errors.city}
          hint={mode === "first" ? "Helps us tell you apart from places with the same name." : undefined}
          autoComplete="address-level2"
          maxLength={80}
        />
        {errors.page && <ErrorLine message={errors.page} />}
        <button type="submit" className={a.primary} aria-busy={busy}>
          <BusyLabel busy={busy} idle={copy.button} working="Starting…" />
        </button>
        {onHelp && (
          <p className={a.alt} style={{ margin: 0, textAlign: "center" }}>
            Still not finding it?{" "}
            <button type="button" className={a.link} onClick={onHelp}>
              Get help from Thrive
            </button>
          </p>
        )}
      </form>
    </>
  );
}

/** One general message while a search runs. */
function SearchView({ line, error }: { line: string; error: string | null }) {
  return (
    <>
      <h1 className={`serif ${a.title}`}>Looking you up</h1>
      <p className={s.looking} role="status">
        <span className={s.ring} aria-hidden="true" />
        {line}
      </p>
      {error && <ErrorLine message={error} />}
      <p className={s.note} style={{ marginTop: 24 }}>
        You can leave this page. We’ll keep going.
      </p>
    </>
  );
}

/** The logo we found, or the first letter of the name on a plain tile. Never a random photo. */
function LogoTile({ name, url, size = 40 }: { name: string; url: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  const letter = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  if (url && !broken) {
    // A logo on the business's own site: any host, so a plain img rather than next/image.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={s.logo} src={url} alt="" width={size} height={size} onError={() => setBroken(true)} referrerPolicy="no-referrer" />;
  }
  return (
    <span className={`serif ${s.tile}`} style={{ width: size, height: size }} aria-hidden="true">
      {letter}
    </span>
  );
}

function BizText({ name, category, city, link }: { name: string; category: string | null; city: string | null; link: string | null }) {
  const line = [category, city].filter(Boolean).join(" · ");
  return (
    <span className={s.bizText}>
      <strong>{name}</strong>
      {line && <span>{line}</span>}
      {link && (
        <span className={s.bizLink} title={link}>
          {link}
        </span>
      )}
    </span>
  );
}

/** A3 "Is this you?" with one match, A3b "Which one is you?" with several. */
function MatchView({
  identify,
  onConfirmed,
  onRejected,
  onBack,
}: {
  identify: Identify;
  onConfirmed: (b: Omit<Identity, "presence">) => void;
  onRejected: (s: IdentifySummary) => void;
  onBack: () => void;
}) {
  const matches = identify.candidates;
  const many = matches.length > 1;
  const [chosen, setChosen] = useState(matches[0]!.id);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (busy) return;
    setBusy("yes");
    setError(null);
    const res = await api<{ business: Omit<Identity, "presence"> }>(`/v1/business/identify/${identify.id}/confirm`, {
      method: "POST",
      body: { candidate_id: chosen },
    });
    if (res.ok) return onConfirmed(res.data.business);
    setBusy(null);
    setError(res.error.message);
  };
  const reject = async () => {
    if (busy) return;
    setBusy("no");
    setError(null);
    const res = await api<IdentifySummary>(`/v1/business/identify/${identify.id}/reject`, { method: "POST" });
    setBusy(null);
    if (res.ok) onRejected(res.data);
    else setError(res.error.message);
  };

  const one = matches[0]!;
  return (
    <>
      <BackButton onClick={onBack} disabled={busy !== null} />
      <h1 className={`serif ${a.title}`}>{many ? "Which one is you?" : "Is this you?"}</h1>
      <p className={a.lead}>{many ? "We found a few businesses with this name. Pick yours." : "Here’s what we found online."}</p>
      <div className={a.fields}>
        {many ? (
          <fieldset className={s.group}>
            <legend className="sr-only">Your business</legend>
            {matches.map((m) => (
              <label key={m.id} className={s.option}>
                <input type="radio" name="business" value={m.id} checked={chosen === m.id} onChange={() => setChosen(m.id)} />
                <LogoTile name={m.name} url={m.logo_url} />
                <BizText name={m.name} category={m.category} city={m.city} link={m.link} />
              </label>
            ))}
          </fieldset>
        ) : (
          <div className={s.bizCard}>
            <LogoTile name={one.name} url={one.logo_url} size={56} />
            <BizText name={one.name} category={one.category} city={one.city} link={one.link} />
          </div>
        )}
        {error && <ErrorLine message={error} />}
        <button type="button" className={a.primary} onClick={confirm} aria-busy={busy === "yes"}>
          <BusyLabel busy={busy === "yes"} idle={many ? "That’s us" : "Yes, that’s us"} working="Saving…" />
        </button>
        <button type="button" className={`${a.link} ${s.centerLink}`} onClick={reject} aria-busy={busy === "no"} disabled={busy !== null}>
          {many ? "None of these, search again" : "No, search again"}
        </button>
      </div>
    </>
  );
}

const HELP_COPY: Record<HelpReason, { lead: string; promise: string; sent: string }> = {
  business_not_found: {
    lead: "Thrive needs to find your business online to send customers to it.",
    promise: "Someone from Thrive will contact you within one business day to help you finish setting up.",
    sent: "Someone from Thrive will contact you within one business day to find your business together.",
  },
  no_sales_channel: {
    lead: "Thrive needs a place where customers can buy from you to send them there.",
    promise: "Someone from Thrive will contact you within one business day to find the best place for your ads to send people.",
    sent: "Someone from Thrive will contact you within one business day to set up where your ads send people.",
  },
};

/** A5 and B5: name and phone, both required. Thrive calls or texts them. */
function HelpView({ reason, me, onBack, onSent }: { reason: HelpReason; me: Me; onBack?: () => void; onSent: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; phone?: string; page?: string }>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const copy = HELP_COPY[reason];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const next = {
      name: name.trim() ? undefined : "Enter your name.",
      phone: phone.replace(/\D/g, "").length >= 7 ? undefined : phone.trim() ? "Enter a phone number we can call, like (973) 555-0142." : "Enter your phone number.",
    };
    setErrors(next);
    if (next.name) return nameRef.current?.focus();
    if (next.phone) return phoneRef.current?.focus();
    setBusy(true);
    const res = await api<{ id: string }>("/v1/support/requests", { method: "POST", body: { reason, name: name.trim(), phone: phone.trim() } });
    setBusy(false);
    if (res.ok) {
      try {
        localStorage.setItem(helpKey(me.user.id, reason), "1");
      } catch {
        // private mode: the screen still says it was sent
      }
      return onSent();
    }
    if (res.error.field === "name" || res.error.field === "phone") setErrors({ [res.error.field]: res.error.message });
    else setErrors({ page: res.error.message });
  };

  return (
    <>
      {onBack && <BackButton onClick={onBack} disabled={busy} />}
      <h1 className={`serif ${a.title}`}>Let’s set this up together</h1>
      <p className={a.lead}>{copy.lead}</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <div className={s.works}>
          <span>{copy.promise}</span>
        </div>
        <TextField
          id="help-name"
          label="Your name"
          value={name}
          onChange={(v) => {
            setName(v);
            if (errors.name) setErrors({ ...errors, name: undefined });
          }}
          error={errors.name}
          inputRef={nameRef}
          autoComplete="name"
          maxLength={120}
        />
        <TextField
          id="help-phone"
          label="Phone"
          type="tel"
          value={phone}
          onChange={(v) => {
            setPhone(v);
            if (errors.phone) setErrors({ ...errors, phone: undefined });
          }}
          error={errors.phone}
          hint="We’ll call or text you here. We won’t share it."
          inputRef={phoneRef}
          autoComplete="tel"
          inputMode="tel"
          maxLength={40}
        />
        {errors.page && <ErrorLine message={errors.page} />}
        <button type="submit" className={a.primary} aria-busy={busy}>
          <BusyLabel busy={busy} idle="Have someone contact me" working="Sending…" />
        </button>
      </form>
    </>
  );
}

/** A6 and B6. */
function HelpSentView({ reason }: { reason: HelpReason }) {
  return (
    <>
      <h1 className={`serif ${a.title}`}>We’ll be in touch</h1>
      <p className={a.lead}>{HELP_COPY[reason].sent}</p>
      <div className={s.done} role="status">
        <Check size={16} />
        <span>Your setup is saved. When it’s sorted out, you’ll pick up right here.</span>
      </div>
    </>
  );
}

function PresenceArea({
  value,
  onChange,
  error,
  hint,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  hint: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className={a.field}>
      <label className={a.label} htmlFor="presence">
        How people order, book or reach you
      </label>
      <textarea
        id="presence"
        className={`${s.textarea} ${s.tall}`}
        value={value}
        placeholder={placeholder}
        maxLength={500}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "presence-error presence-hint" : "presence-hint"}
      />
      {error && (
        <p id="presence-error" className={a.fieldError}>
          {error}
        </p>
      )}
      <span id="presence-hint" className={s.hint}>
        {hint}
      </span>
    </div>
  );
}

async function startSellSearch(presence: string): Promise<{ id: string | null; error: string | null; code?: string }> {
  const res = await api<{ lookup_id: string }>("/v1/business", { method: "POST", body: { presence: presence.trim() } });
  if (res.ok) return { id: res.data.lookup_id, error: null };
  if (res.error.code === "lookup_running" && "lookup_id" in res.error) return { id: String(res.error.lookup_id), error: null };
  return { id: null, error: res.error.message, code: res.error.code };
}

/** B1: the confirmed business, and how people buy from them in their own words. */
function SellAskView({
  identity,
  presence,
  setPresence,
  me,
  onStarted,
  onBack,
}: {
  identity: Identity;
  presence: string;
  setPresence: (v: string) => void;
  me: Me;
  onStarted: (id: string) => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (presence.trim().length < 3) return setError("Tell us how people buy from you.");
    setBusy(true);
    const res = await startSellSearch(presence);
    if (res.id) return onStarted(res.id);
    setBusy(false);
    if (res.code === "wrong_step") return router.replace(STEP_PATH[me.onboarding.step]);
    setError(res.error);
  };
  return (
    <>
      <BackButton onClick={onBack} disabled={busy} />
      <h1 className={`serif ${a.title}`}>How do people buy from you?</h1>
      <p className={a.lead}>Tell us in your own words. We’ll find each place online.</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <div className={s.bizCard}>
          <LogoTile name={identity.name} url={identity.logo_url} />
          <BizText name={identity.name} category={identity.category} city={identity.city} link={identity.link} />
        </div>
        <PresenceArea
          value={presence}
          onChange={(v) => {
            setPresence(v);
            setError(null);
          }}
          error={error}
          placeholder="Most people order on WhatsApp or call us. We’re on DoorDash, and people book tables on our website."
          hint="For example: “walk-ins, Instagram DMs and Uber Eats”."
        />
        <button type="submit" className={a.primary} aria-busy={busy}>
          <BusyLabel busy={busy} idle="Find where I sell" working="Starting…" />
        </button>
      </form>
    </>
  );
}

/** B4: nowhere to sell found. Edit the words and search again, or get help. */
function SellMissedView({
  presence,
  setPresence,
  onStarted,
  onHelp,
  onBack,
}: {
  presence: string;
  setPresence: (v: string) => void;
  onStarted: (id: string) => void;
  onHelp: () => void;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (presence.trim().length < 3) return setError("Tell us how people buy from you.");
    setBusy(true);
    setError(null);
    const res = await startSellSearch(presence);
    if (res.id) return onStarted(res.id);
    setBusy(false);
    setError(res.error);
  };
  return (
    <>
      <BackButton onClick={onBack} disabled={busy} />
      <h1 className={`serif ${a.title}`}>We couldn’t find where you sell</h1>
      <p className={a.lead}>Ads need a place online where people can buy, book or message you. Add more detail and we’ll look again.</p>
      <form className={a.fields} onSubmit={submit} noValidate>
        <PresenceArea
          value={presence}
          onChange={(v) => {
            setPresence(v);
            setError(null);
          }}
          error={error}
          hint="Add a link, a phone or WhatsApp number, or an app you’re on."
          autoFocus
        />
        <button type="submit" className={a.primary} aria-busy={busy}>
          <BusyLabel busy={busy} idle="Search again" working="Starting…" />
        </button>
        <p className={a.alt} style={{ margin: 0, textAlign: "center" }}>
          Still nothing?{" "}
          <button type="button" className={a.link} onClick={onHelp}>
            Get help from Thrive
          </button>
        </p>
      </form>
    </>
  );
}

function PlacesView({
  lookupId,
  places,
  setPlaces,
  onStarted,
  me,
  onBack,
}: {
  lookupId: string;
  places: Place[];
  setPlaces: (p: Place[]) => void;
  onStarted: (id: string) => void;
  me: Me;
  onBack: () => void;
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
      <BackButton onClick={onBack} disabled={busy} />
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
