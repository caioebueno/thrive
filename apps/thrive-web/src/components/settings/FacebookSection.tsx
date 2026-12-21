"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { startFacebookConnect, useResetOnReturn } from "@/lib/session";
import { moneyFormat, formatMoney } from "@/lib/money";
import { AlertCircle, Briefcase, Check, FacebookMark, Info } from "../icons";
import type { Assets, Settings } from "./types";
import { Spin, useDismiss, useFlash } from "./ui";
import s from "./settings.module.css";

type Panel = "page" | "account" | "who" | "pick" | null;

/** What came back from Facebook Login started here (?facebook=…). */
export type ReturnFromFacebook = "connected" | "failed" | null;

/**
 * "Your ads run on the {page} page and are paid from the {account} account, through {name}'s Facebook."
 * Each underlined name opens a small panel under the sentence. Only Thrive's saved choice changes.
 */
export function FacebookSection({
  settings,
  onChange,
  returned,
}: {
  settings: Settings;
  onChange: (fb: Settings["facebook"]) => void;
  returned: ReturnFromFacebook;
}) {
  const fb = settings.facebook;
  const needsPick = !fb.page || !fb.ad_account;
  const [panel, setPanel] = useState<Panel>(needsPick && fb.connected ? "pick" : null);
  const [saved, flashSaved] = useFlash();
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, panel !== null && panel !== "pick", () => setPanel(null));

  const who = fb.user_name ? `${fb.user_name}` : null;
  const toggle = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  const done = (next: Settings["facebook"]) => {
    onChange(next);
    setPanel(null);
    flashSaved();
  };

  return (
    <section className={s.section} aria-labelledby="fb-h">
      <h2 id="fb-h" className={s.h2}>
        Facebook
      </h2>
      <div className={`${s.fb} ${s.anchor}`} ref={ref}>
        <span className={s.fbMark}>
          <FacebookMark />
        </span>
        <div className={s.fbText}>
          {needsPick ? (
            <p className={s.sentence}>
              <span className={s.needs}>Pick the page your ads come from and the account that pays.</span> You’re connected
              through {who ? `${who}’s` : "your"} Facebook.
            </p>
          ) : (
            <p className={s.sentence}>
              Your ads run on the{" "}
              <button type="button" className={s.ul} aria-expanded={panel === "page"} aria-haspopup="dialog" onClick={() => toggle("page")}>
                {fb.page!.name}
              </button>{" "}
              page and are paid from the{" "}
              <button
                type="button"
                className={s.ul}
                aria-expanded={panel === "account"}
                aria-haspopup="dialog"
                onClick={() => toggle("account")}
              >
                {fb.ad_account!.name}
              </button>{" "}
              account, through{" "}
              <button type="button" className={s.ul} aria-expanded={panel === "who"} aria-haspopup="dialog" onClick={() => toggle("who")}>
                {who ?? "your Facebook account"}
              </button>
              {who ? "’s Facebook." : "."}
            </p>
          )}
          <div className={s.hint}>
            {needsPick ? (
              <button type="button" className={s.lk} onClick={() => setPanel("pick")} hidden={panel === "pick"}>
                Pick them now
              </button>
            ) : (
              <span>Tap an underlined name to change it.</span>
            )}
            {saved && (
              <span className={s.saved} role="status">
                <Check /> Saved
              </span>
            )}
          </div>
          {returned === "failed" && panel === null && (
            <p className={`${s.note} ${s.err}`} role="alert">
              <AlertCircle /> Facebook didn’t finish connecting. Nothing changed. Try again any time.
            </p>
          )}
        </div>

        {panel === "page" && <PagePanel settings={settings} onCancel={() => setPanel(null)} onSaved={done} />}
        {panel === "account" && <AccountPanel settings={settings} onCancel={() => setPanel(null)} onSaved={done} />}
        {panel === "who" && <WhoPanel who={who} onCancel={() => setPanel(null)} />}
        {panel === "pick" && <PickBothPanel settings={settings} onCancel={needsPick ? null : () => setPanel(null)} onSaved={done} />}
      </div>
    </section>
  );
}

/** Pages and ad accounts the connected Facebook account can use, read when a panel opens. */
function useAssets() {
  const [assets, setAssets] = useState<Assets | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<Assets>("/v1/facebook/assets").then((res) => {
      if (!live) return;
      if (res.ok) setAssets(res.data);
      else setError(res.error.message);
    });
    return () => {
      live = false;
    };
  }, []);
  return { assets, error };
}

async function saveFacebook(body: { page_id?: string; ad_account_id?: string }) {
  return api<{ page: Settings["facebook"]["page"]; ad_account: Settings["facebook"]["ad_account"] }>("/v1/settings/facebook", {
    method: "PUT",
    body,
  });
}

function PanelShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={`${s.pop} ${s.popFb}`} role="dialog" aria-label={label}>
      {children}
    </div>
  );
}

function Loading() {
  return (
    <div className={s.note} role="status">
      <Spin green /> Reading Facebook…
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function followers(n: number | null) {
  if (n === null) return null;
  const short = n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}K` : String(n);
  return `${short} ${n === 1 ? "follower" : "followers"}`;
}

function Radio({
  on,
  disabled,
  onPick,
  icon,
  name,
  sub,
  now,
}: {
  on: boolean;
  disabled?: boolean;
  onPick: () => void;
  icon: React.ReactNode;
  name: string;
  sub: string | null;
  now: boolean;
}) {
  return (
    <button type="button" role="radio" aria-checked={on} className={s.opt} disabled={disabled} onClick={onPick}>
      <span className={s.dot} aria-hidden="true" />
      {icon}
      <span className={s.optText}>
        <span className={s.optName}>{name}</span>
        {sub && <span className={s.small}>{sub}</span>}
      </span>
      {now && <span className={s.now}>Now</span>}
    </button>
  );
}

function PagePanel({
  settings,
  onCancel,
  onSaved,
}: {
  settings: Settings;
  onCancel: () => void;
  onSaved: (fb: Settings["facebook"]) => void;
}) {
  const current = settings.facebook.page!;
  const { assets, error } = useAssets();
  const [pick, setPick] = useState(current.id);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const pages = assets?.pages ?? [];
  const picked = pages.find((p) => p.id === pick);
  const changed = pick !== current.id && !!picked;

  if (assets && pages.length <= 1) {
    return (
      <PanelShell label="Your pages">
        <div className={s.popTitle}>
          <span>{pages[0]?.name ?? current.name} is the only page you manage</span>
          <span className={s.small}>To use another page, ask its admin to add you on Facebook. Then come back here.</span>
        </div>
        <div className={s.row}>
          <button type="button" className={`${s.b} ${s.bp}`} onClick={onCancel}>
            Got it
          </button>
          <a className={`${s.b} ${s.bq}`} href="https://www.facebook.com/pages/?category=your_pages" target="_blank" rel="noreferrer">
            Open Facebook
          </a>
        </div>
      </PanelShell>
    );
  }

  const save = async () => {
    if (!changed) return;
    setBusy(true);
    setSaveError(null);
    const res = await saveFacebook({ page_id: pick });
    setBusy(false);
    if (!res.ok) return setSaveError(res.error.message);
    onSaved({ ...settings.facebook, page: res.data.page, ad_account: res.data.ad_account });
  };

  return (
    <PanelShell label="Change page">
      <div className={s.popTitle}>
        <span>Which page should your ads come from?</span>
        <span className={s.small}>Pages you manage on Facebook.</span>
      </div>
      {error ? (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {error}
        </p>
      ) : !assets ? (
        <Loading />
      ) : (
        <div className={s.opts} role="radiogroup" aria-label="Pages">
          {pages.map((p) => (
            <Radio
              key={p.id}
              on={pick === p.id}
              onPick={() => setPick(p.id)}
              icon={<span className={s.initials}>{initials(p.name)}</span>}
              name={p.name}
              sub={followers(p.followers)}
              now={p.id === current.id}
            />
          ))}
        </div>
      )}
      {changed && (
        <p className={s.note}>
          <Info /> Your ads will show as {picked!.name}. Your Journal and results so far stay as they are.
        </p>
      )}
      {saveError && (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {saveError}
        </p>
      )}
      <div className={s.row}>
        <button type="button" className={`${s.b} ${s.bp}`} disabled={!changed || busy} onClick={save}>
          {busy ? (
            <>
              <Spin /> Saving
            </>
          ) : (
            `Use ${changed ? picked!.name : "this page"}`
          )}
        </button>
        <button type="button" className={`${s.b} ${s.bq}`} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </PanelShell>
  );
}

function accountSub(a: Assets["ad_accounts"][number]) {
  if (!a.can_advertise) return "Can’t run ads right now";
  if (!a.has_payment_method) return "No payment method";
  return [a.currency, a.payment_label].filter(Boolean).join(" · ");
}

function AccountPanel({
  settings,
  onCancel,
  onSaved,
}: {
  settings: Settings;
  onCancel: () => void;
  onSaved: (fb: Settings["facebook"]) => void;
}) {
  const current = settings.facebook.ad_account!;
  const { assets, error } = useAssets();
  const [pick, setPick] = useState(current.id);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const accounts = assets?.ad_accounts ?? [];
  const picked = accounts.find((a) => a.id === pick);
  const changed = pick !== current.id && !!picked;
  const blocked = accounts.filter((a) => !a.can_advertise || !a.has_payment_method);
  const weekly = settings.budget.weekly_amount_cents;

  const save = async () => {
    if (!changed) return;
    setBusy(true);
    setSaveError(null);
    const res = await saveFacebook({ ad_account_id: pick });
    setBusy(false);
    if (!res.ok) return setSaveError(res.error.message);
    onSaved({ ...settings.facebook, page: res.data.page, ad_account: res.data.ad_account });
  };

  return (
    <PanelShell label="Change ad account">
      <div className={s.popTitle}>
        <span>Which ad account should pay?</span>
        <span className={s.small}>Accounts you can use on Facebook.</span>
      </div>
      {error ? (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {error}
        </p>
      ) : !assets ? (
        <Loading />
      ) : (
        <div className={s.opts} role="radiogroup" aria-label="Ad accounts">
          {accounts.map((a) => (
            <Radio
              key={a.id}
              on={pick === a.id}
              disabled={!a.can_advertise || !a.has_payment_method}
              onPick={() => setPick(a.id)}
              icon={
                <span className={s.roundIcon}>
                  <Briefcase />
                </span>
              }
              name={a.name}
              sub={accountSub(a)}
              now={a.id === current.id}
            />
          ))}
        </div>
      )}
      {changed ? (
        <p className={s.note}>
          <Info /> {picked!.name} pays from now on.
          {weekly !== null && ` Your budget stays ${formatMoney(weekly, moneyFormat(settings.budget.currency))} a week.`}
        </p>
      ) : (
        blocked.length > 0 && (
          <p className={s.note}>
            <Info /> {blocked.length === 1 ? `${blocked[0]!.name} can’t` : "Some accounts can’t"} be picked. Add a payment method on
            Facebook first.
          </p>
        )
      )}
      {saveError && (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {saveError}
        </p>
      )}
      <div className={s.row}>
        <button type="button" className={`${s.b} ${s.bp}`} disabled={!changed || busy} onClick={save}>
          {busy ? (
            <>
              <Spin /> Saving
            </>
          ) : (
            `Use ${changed ? picked!.name : "this account"}`
          )}
        </button>
        <button type="button" className={`${s.b} ${s.bq}`} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </PanelShell>
  );
}

function WhoPanel({ who, onCancel }: { who: string | null; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useResetOnReturn(() => setBusy(false));
  const go = async () => {
    setBusy(true);
    const err = await startFacebookConnect();
    if (err) {
      setBusy(false);
      setError(err);
    }
  };
  return (
    <PanelShell label="Use a different Facebook account">
      <div className={s.popTitle}>
        <span>Use a different Facebook account?</span>
        <span className={s.small}>You’ll log in to Facebook, then pick a page and an ad account.</span>
      </div>
      {error && (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {error}
        </p>
      )}
      <div className={s.row}>
        <button type="button" className={`${s.b} ${s.bp}`} onClick={go} disabled={busy}>
          {busy ? (
            <>
              <Spin /> Opening Facebook
            </>
          ) : (
            "Continue to Facebook"
          )}
        </button>
        <button type="button" className={`${s.b} ${s.bq}`} onClick={onCancel} disabled={busy}>
          Keep {who ?? "this account"}
        </button>
      </div>
    </PanelShell>
  );
}

/** Back from Facebook with another account: both picks on one panel. */
function PickBothPanel({
  settings,
  onCancel,
  onSaved,
}: {
  settings: Settings;
  onCancel: (() => void) | null;
  onSaved: (fb: Settings["facebook"]) => void;
}) {
  const fb = settings.facebook;
  const { assets, error } = useAssets();
  const usable = (assets?.ad_accounts ?? []).filter((a) => a.can_advertise && a.has_payment_method);
  const [page, setPage] = useState<string | null>(fb.page?.id ?? null);
  const [account, setAccount] = useState<string | null>(fb.ad_account?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!assets) return;
    if (!page && assets.pages.length === 1) setPage(assets.pages[0]!.id);
    if (!account && usable.length === 1) setAccount(usable[0]!.id);
    // Only when the lists arrive: one page or one usable account is picked for them.
  }, [assets]);

  const [switching, setSwitching] = useState(false);
  useResetOnReturn(() => setSwitching(false));
  const other = async () => {
    setSwitching(true);
    const err = await startFacebookConnect();
    if (err) {
      setSwitching(false);
      setSaveError(err);
    }
  };

  if (assets && (assets.pages.length === 0 || assets.ad_accounts.length === 0)) {
    const who = fb.user_name ?? "This Facebook account";
    return (
      <PanelShell label="Nothing to pick">
        <div className={s.popTitle}>
          <span>{who} has no page or ad account</span>
          <span className={s.small}>Ask the page admin to add this account on Facebook, or log in with another one.</span>
        </div>
        <div className={s.row}>
          <button type="button" className={`${s.b} ${s.bp}`} onClick={other} disabled={switching}>
            {switching ? (
              <>
                <Spin /> Opening Facebook
              </>
            ) : (
              "Try another account"
            )}
          </button>
        </div>
      </PanelShell>
    );
  }

  const save = async () => {
    if (!page || !account) return;
    setBusy(true);
    setSaveError(null);
    const res = await saveFacebook({ page_id: page, ad_account_id: account });
    setBusy(false);
    if (!res.ok) return setSaveError(res.error.message);
    onSaved({ ...fb, page: res.data.page, ad_account: res.data.ad_account });
  };

  return (
    <PanelShell label="Pick a page and an ad account">
      <div className={s.popTitle}>
        <span>Which page should your ads come from?</span>
        <span className={s.small}>Pages you manage on Facebook.</span>
      </div>
      {error ? (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {error}
        </p>
      ) : !assets ? (
        <Loading />
      ) : (
        <>
          <div className={s.opts} role="radiogroup" aria-label="Pages">
            {assets.pages.map((p) => (
              <Radio
                key={p.id}
                on={page === p.id}
                onPick={() => setPage(p.id)}
                icon={<span className={s.initials}>{initials(p.name)}</span>}
                name={p.name}
                sub={followers(p.followers)}
                now={false}
              />
            ))}
          </div>
          <div className={s.popTitle}>
            <span>Which ad account should pay?</span>
          </div>
          <div className={s.opts} role="radiogroup" aria-label="Ad accounts">
            {assets.ad_accounts.map((a) => (
              <Radio
                key={a.id}
                on={account === a.id}
                disabled={!a.can_advertise || !a.has_payment_method}
                onPick={() => setAccount(a.id)}
                icon={
                  <span className={s.roundIcon}>
                    <Briefcase />
                  </span>
                }
                name={a.name}
                sub={accountSub(a)}
                now={false}
              />
            ))}
          </div>
        </>
      )}
      {saveError && (
        <p className={`${s.note} ${s.err}`} role="alert">
          <AlertCircle /> {saveError}
        </p>
      )}
      <div className={s.row}>
        <button type="button" className={`${s.b} ${s.bp}`} disabled={!page || !account || busy} onClick={save}>
          {busy ? (
            <>
              <Spin /> Saving
            </>
          ) : (
            "Use these"
          )}
        </button>
        {onCancel && (
          <button type="button" className={`${s.b} ${s.bq}`} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
    </PanelShell>
  );
}
