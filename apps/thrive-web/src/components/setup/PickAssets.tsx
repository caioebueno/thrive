"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, preload, type ApiErrorBody } from "@/lib/api";
import { rememberStep, STEP_PATH, startFacebookConnect, useMe, type Me } from "@/lib/session";
import { AlertCircle, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";

type Missing = "page" | "ad_account" | "payment_method";

interface AdAccount {
  id: string;
  name: string;
  currency: string;
  last_spend_at: string | null;
  has_payment_method: boolean;
  payment_label: string | null;
  can_advertise: boolean;
}

interface Page {
  id: string;
  name: string;
  followers: number | null;
}

interface Assets {
  ad_accounts: AdAccount[];
  pages: Page[];
  missing: Missing[];
  create_links: Record<Missing, string>;
}

function AssetsLoading() {
  return (
    <>
      <h1 className={`serif ${a.title}`}>Pick your ad account</h1>
      <p className={`${a.lead} ${s.loading}`} role="status">
        <Spinner />
        Looking in your Facebook account…
      </p>
    </>
  );
}

export function PickAssets() {
  const me = useMe((step) => step === "pick_assets");
  const router = useRouter();
  const [assets, setAssets] = useState<Assets | null>(null);
  const [loadError, setLoadError] = useState<ApiErrorBody | null>(null);
  const [checking, setChecking] = useState(false);
  const [stillMissing, setStillMissing] = useState(false);

  const load = useCallback(
    async (refresh: boolean) => {
      const res = await api<Assets>(`/v1/facebook/assets${refresh ? "?refresh=1" : ""}`);
      if (res.ok) {
        setLoadError(null);
        setStillMissing(false);
        setAssets(res.data);
        return res.data;
      }
      if (res.error.code === "meta_reconnect") {
        router.replace("/setup/connect?reason=expired");
      } else if (res.error.code === "not_connected") {
        router.replace("/setup/connect");
      } else if (res.error.code === "not_signed_in") {
        router.replace("/login?error=not_signed_in");
      } else {
        setLoadError(res.error);
      }
      return null;
    },
    [router],
  );

  useEffect(() => {
    if (me) void load(false);
  }, [me, load]);

  // Fetch the next screen's code now, so Continue opens it straight away.
  useEffect(() => router.prefetch(STEP_PATH.business), [router]);

  // Coming back from the Facebook tab: check again quietly.
  useEffect(() => {
    if (!assets?.missing.length) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [assets, load]);

  const checkAgain = async () => {
    if (checking) return;
    setChecking(true);
    setStillMissing(false);
    const before = assets?.missing.join(",");
    const fresh = await load(true);
    setChecking(false);
    // Only when nothing changed; a new screen speaks for itself.
    if (fresh?.missing.length && fresh.missing.join(",") === before) setStillMissing(true);
  };

  if (!me) return <AssetsLoading />;

  if (loadError) {
    return (
      <>
        <h1 className={`serif ${a.title}`}>Pick your ad account</h1>
        <div className={a.fields}>
          <div className={a.pageError} role="alert">
            <span className={a.icon}>
              <AlertCircle />
            </span>
            <span>{loadError.message}</span>
          </div>
          <button type="button" className={a.primary} onClick={checkAgain} aria-busy={checking}>
            {checking ? (
              <>
                <Spinner />
                Trying again…
              </>
            ) : (
              "Try again"
            )}
          </button>
        </div>
      </>
    );
  }

  if (!assets) return <AssetsLoading />;

  if (assets.missing.length) {
    return <MissingView assets={assets} checking={checking} stillMissing={stillMissing} onCheck={checkAgain} />;
  }

  return <PickView assets={assets} me={me} />;
}

function PickView({ assets, me }: { assets: Assets; me: Me }) {
  const router = useRouter();
  const ready = assets.ad_accounts.filter((x) => x.can_advertise);
  const [accountId, setAccountId] = useState(
    (ready.find((x) => x.has_payment_method) ?? ready[0] ?? assets.ad_accounts[0])?.id ?? "",
  );
  const [pageId, setPageId] = useState(assets.pages[0]?.id ?? "");
  const [busy, setBusy] = useState<"save" | "reconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (busy) return;
    setBusy("save");
    setError(null);
    const res = await api<{ step: string }>("/v1/facebook/selection", {
      method: "PUT",
      body: { ad_account_id: accountId, page_id: pageId },
    });
    if (res.ok) {
      rememberStep("business");
      preload("/v1/business");
      router.push(STEP_PATH.business);
      return;
    }
    setBusy(null);
    if (res.error.code === "wrong_step") router.replace(STEP_PATH[me.onboarding.step]);
    else if (res.error.code === "missing") setError("This ad account doesn’t have a card yet. Pick another, or add a card in Facebook.");
    else setError(res.error.message);
  };

  const reconnect = async () => {
    if (busy) return;
    setBusy("reconnect");
    const problem = await startFacebookConnect();
    if (problem) {
      setBusy(null);
      setError(problem);
    }
  };

  return (
    <>
      <h1 className={`serif ${a.title}`}>Pick your ad account</h1>
      <p className={a.lead}>We found these in your Facebook account.</p>
      <form
        className={a.fields}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset className={s.group}>
          <legend>Ad account</legend>
          {assets.ad_accounts.map((x) => (
            <label key={x.id} className={s.option}>
              <input
                type="radio"
                name="ad_account"
                value={x.id}
                checked={accountId === x.id}
                disabled={!x.can_advertise}
                onChange={() => setAccountId(x.id)}
              />
              <span className={s.optionText}>
                <strong>{x.name}</strong>
                <span>{accountLine(x)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className={s.group}>
          <legend>Facebook page</legend>
          {assets.pages.map((p) => (
            <label key={p.id} className={s.option}>
              <input type="radio" name="page" value={p.id} checked={pageId === p.id} onChange={() => setPageId(p.id)} />
              <span className={s.optionText}>
                <strong>{p.name}</strong>
                <span>{p.followers === null ? "Facebook page" : `${p.followers.toLocaleString("en-US")} followers`}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {error && (
          <div className={a.pageError} role="alert">
            <span className={a.icon}>
              <AlertCircle />
            </span>
            <span>{error}</span>
          </div>
        )}
        <button type="submit" className={a.primary} style={{ marginTop: 8 }} disabled={!accountId || !pageId} aria-busy={busy === "save"}>
          {busy === "save" ? (
            <>
              <Spinner />
              Saving…
            </>
          ) : (
            "Continue"
          )}
        </button>
      </form>
      <p className={a.alt}>
        Missing something?{" "}
        <button type="button" className={a.link} onClick={reconnect} disabled={busy !== null}>
          {busy === "reconnect" ? "Opening Facebook…" : "Reconnect Facebook"}
        </button>
      </p>
    </>
  );
}

function accountLine(x: AdAccount): string {
  if (!x.can_advertise) return `${x.currency} · Turned off in Facebook`;
  const spend = x.last_spend_at ? `Last spend ${daysAgo(x.last_spend_at)}` : "No spend yet";
  return `${x.currency} · ${spend}${x.has_payment_method ? "" : " · No card yet"}`;
}

function daysAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 60) return `${days} days ago`;
  return `${Math.round(days / 30)} months ago`;
}

const COPY: Record<string, { title: string; lead: string; fine: string }> = {
  "page,ad_account": {
    title: "Two things to set up in Facebook",
    lead: "Ads need a page and an ad account. Each opens in Facebook, then come back here.",
    fine: "Links open in a new tab. Keep this one open.",
  },
  "page,payment_method": {
    title: "Two things to set up in Facebook",
    lead: "Ads need a page and a card on your ad account. Each opens in Facebook, then come back here.",
    fine: "Links open in a new tab. Keep this one open.",
  },
  page: {
    title: "Create a Facebook page",
    lead: "Your ad account is ready. Ads also need a page to show under.",
    fine: "We’ll find the new page automatically when you come back.",
  },
  ad_account: {
    title: "Create an ad account",
    lead: "Your page is ready. Ads also need an ad account to run from.",
    fine: "Links open in a new tab. Keep this one open.",
  },
  payment_method: {
    title: "Add a card in Facebook",
    lead: "Almost there. Ads won’t run until your ad account has a payment method.",
    fine: "Only the ad account owner can add a card. Thrive never sees it.",
  },
};

function MissingView({
  assets,
  checking,
  stillMissing,
  onCheck,
}: {
  assets: Assets;
  checking: boolean;
  stillMissing: boolean;
  onCheck: () => void;
}) {
  const miss = new Set(assets.missing);
  const copy = COPY[assets.missing.join(",")] ?? COPY["page,ad_account"]!;
  const account = assets.ad_accounts.find((x) => x.can_advertise && x.has_payment_method) ?? assets.ad_accounts.find((x) => x.can_advertise);
  const page = assets.pages[0];

  return (
    <>
      <h1 className={`serif ${a.title}`}>{copy.title}</h1>
      <p className={a.lead}>{copy.lead}</p>
      <div className={a.fields}>
        <ul className={s.checklist}>
          <CheckRow
            state={miss.has("page") ? "todo" : "done"}
            title="Facebook page"
            sub={miss.has("page") ? "Ads show under your page name." : (page?.name ?? "Ready")}
            action={miss.has("page") ? { label: "Create page", href: assets.create_links.page } : undefined}
          />
          <CheckRow
            state={miss.has("ad_account") ? "todo" : "done"}
            title="Ad account"
            sub={miss.has("ad_account") ? "Where your ads and spend live." : account ? `${account.name} · ${account.currency}` : "Ready"}
            action={miss.has("ad_account") ? { label: "Create ad account", href: assets.create_links.ad_account } : undefined}
          />
          <CheckRow
            state={miss.has("ad_account") ? "wait" : miss.has("payment_method") ? "todo" : "done"}
            title="Payment method"
            sub={
              miss.has("ad_account")
                ? "Needs an ad account first."
                : miss.has("payment_method")
                  ? "Meta charges this card for ads, not Thrive."
                  : (account?.payment_label ?? "Added")
            }
            action={miss.has("payment_method") && !miss.has("ad_account") ? { label: "Add card", href: assets.create_links.payment_method } : undefined}
          />
        </ul>
        <button type="button" className={a.primary} onClick={onCheck} aria-busy={checking}>
          {checking ? (
            <>
              <Spinner />
              Checking…
            </>
          ) : (
            "I’ve done it, check again"
          )}
        </button>
        {stillMissing && !checking ? (
          <p className={s.note} role="status">
            Not there yet. New pages and accounts can take a minute to show up.
          </p>
        ) : (
          <p className={a.fine}>{copy.fine}</p>
        )}
      </div>
      <p className={a.alt}>
        Stuck?{" "}
        <Link className={a.link} href="/help">
          Get help
        </Link>
      </p>
    </>
  );
}

function CheckRow({
  state,
  title,
  sub,
  action,
}: {
  state: "todo" | "done" | "wait";
  title: string;
  sub: string;
  action?: { label: string; href: string };
}) {
  const mark =
    state === "todo" ? (
      <span className={`${s.mark} ${s.markTodo}`} aria-label="To do">
        !
      </span>
    ) : state === "done" ? (
      <span className={`${s.mark} ${s.markDone}`} aria-label="Done">
        ✓
      </span>
    ) : (
      <span className={`${s.mark} ${s.markWait}`} aria-label="Not yet" />
    );
  return (
    <li className={s.checkRow}>
      {mark}
      <span className={s.checkText}>
        <strong>{title}</strong>
        <span>{sub}</span>
      </span>
      {action && (
        <a className={s.outline} href={action.href} target="_blank" rel="noopener noreferrer">
          {action.label}&nbsp;<span aria-hidden="true">↗</span>
          <span className="visually-hidden"> (opens Facebook in a new tab)</span>
        </a>
      )}
    </li>
  );
}
