"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, preload, type ApiErrorBody } from "@/lib/api";
import { rememberStep, STEP_PATH, startFacebookConnect, useMe, useResetOnReturn, type Me, type Step } from "@/lib/session";
import { AlertCircle, Info, MessageCircle, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
import { HelpSentView, HelpView, helpAsked, type HelpReason } from "./HelpRequest";
import { BackButton, useStepBack } from "./parts";

/** useStepBack needs a Me before /v1/me answers; Back isn't shown until it does. */
const FALLBACK_ME: Me = { user: { id: "", email: "" }, business: null, onboarding: { step: "pick_assets", can_go_back: false } };

type Missing = "page" | "ad_account" | "payment_method";

interface AdAccount {
  id: string;
  name: string;
  currency: string;
  last_spend_at: string | null;
  has_payment_method: boolean;
  payment_label: string | null;
  can_advertise: boolean;
  /** The person's role only lets them look. Shown greyed out with "Read-only". */
  read_only: boolean;
}

interface Page {
  id: string;
  name: string;
  followers: number | null;
  /** False when their role on the Page doesn't let them advertise for it. */
  can_advertise: boolean;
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
  // "Get help" on the Missing and Read-only screens: Thrive calls them and sets it up with them.
  const [help, setHelp] = useState<{ reason: HelpReason; sent: boolean } | null>(null);
  // Back to Connect Facebook, on every Pick and Missing screen.
  const back = useStepBack(me ?? FALLBACK_ME, (message) => setLoadError({ code: "back_failed", message }));
  const backEl = back.goBack ? <BackButton onClick={back.goBack} disabled={back.busy || checking} /> : null;
  // The account and Page list, opened with Back from a Missing screen even while something is missing.
  const [list, setList] = useState(false);
  // An account they picked that has no card yet: "Add a card" is for that one, and Back returns to the list with it picked.
  const [cardFor, setCardFor] = useState<{ accountId: string; pageId: string } | null>(null);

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
  useEffect(() => router.prefetch(STEP_PATH.budget), [router]);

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

  if (help?.sent) return <HelpSentView reason={help.reason} />;
  if (help) {
    return <HelpView reason={help.reason} me={me} onBack={() => setHelp(null)} onSent={() => setHelp({ ...help, sent: true })} />;
  }

  if (loadError) {
    return (
      <>
        {backEl}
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

  const askHelp = (reason: HelpReason) => setHelp({ reason, sent: helpAsked(me.user.id, reason) });

  // Back on a Missing screen opens the list when there is something to pick from; otherwise it goes to Connect.
  const canList = assets.ad_accounts.some((x) => x.can_advertise) && assets.pages.some((p) => p.can_advertise);
  const toList = (
    <BackButton
      onClick={() => {
        setList(true);
        setStillMissing(false);
      }}
      disabled={checking}
    />
  );

  const cardAccount = cardFor ? assets.ad_accounts.find((x) => x.id === cardFor.accountId) : undefined;
  if (cardFor && cardAccount && !cardAccount.has_payment_method && !list) {
    return (
      <MissingView
        assets={{ ...assets, missing: ["payment_method"] }}
        account={cardAccount}
        page={assets.pages.find((p) => p.id === cardFor.pageId)}
        checking={checking}
        stillMissing={stillMissing}
        onCheck={checkAgain}
        back={toList}
        onHelp={() => askHelp("no_ad_account")}
      />
    );
  }

  if (list || (cardFor && !assets.missing.length)) {
    return (
      <PickView
        assets={assets}
        me={me}
        back={backEl}
        initial={cardFor}
        onNeedsCard={(sel) => {
          setCardFor(sel);
          setList(false);
          setStillMissing(false);
        }}
      />
    );
  }

  // Ad accounts are there, but every one is read-only.
  if (assets.missing.join(",") === "ad_account" && assets.ad_accounts.some((x) => x.read_only)) {
    return <ReadOnlyView assets={assets} back={canList ? toList : backEl} onHelp={() => askHelp("no_ad_account")} />;
  }

  if (assets.missing.length) {
    return (
      <MissingView
        assets={assets}
        checking={checking}
        stillMissing={stillMissing}
        onCheck={checkAgain}
        back={canList ? toList : backEl}
        onHelp={() => askHelp(assets.missing.includes("page") ? "no_facebook_page" : "no_ad_account")}
      />
    );
  }

  return (
    <PickView
      assets={assets}
      me={me}
      back={backEl}
      initial={null}
      onNeedsCard={(sel) => {
        setCardFor(sel);
        setStillMissing(false);
      }}
    />
  );
}

function PickView({
  assets,
  me,
  back,
  initial,
  onNeedsCard,
}: {
  assets: Assets;
  me: Me;
  back: ReactNode;
  /** What they had picked before "Add a card", when they come back with Back. */
  initial: { accountId: string; pageId: string } | null;
  /** They picked an account without a card: open "Add a card" for it. */
  onNeedsCard: (sel: { accountId: string; pageId: string }) => void;
}) {
  const router = useRouter();
  // Nothing is picked for them: they choose both.
  const [accountId, setAccountId] = useState(initial?.accountId ?? "");
  const [pageId, setPageId] = useState(initial?.pageId ?? "");
  const many = assets.ad_accounts.length + assets.pages.length > 4;
  const readOnly = assets.ad_accounts.some((x) => x.read_only) || assets.pages.some((p) => !p.can_advertise);
  const [busy, setBusy] = useState<"save" | "reconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (busy) return;
    setBusy("save");
    setError(null);
    const res = await api<{ step: Step }>("/v1/facebook/selection", {
      method: "PUT",
      body: { ad_account_id: accountId, page_id: pageId },
    });
    if (res.ok) {
      rememberStep(res.data.step);
      preload("/v1/budget");
      router.push(STEP_PATH[res.data.step]);
      return;
    }
    setBusy(null);
    if (res.error.code === "wrong_step") router.replace(STEP_PATH[me.onboarding.step]);
    else if (res.error.code === "missing" && assets.ad_accounts.find((x) => x.id === accountId)?.can_advertise) onNeedsCard({ accountId, pageId });
    else if (res.error.code === "missing") setError("This ad account can’t run ads right now. Pick another, or check it in Facebook.");
    else setError(res.error.message);
  };

  useResetOnReturn(() => setBusy(null));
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
      {back}
      <h1 className={`serif ${a.title}`}>Pick your ad account</h1>
      <p className={a.lead}>
        {many
          ? `We found ${plural(assets.ad_accounts.length, "ad account")} and ${plural(assets.pages.length, "Page")}.`
          : "We found these in your Facebook account."}
      </p>
      <form
        className={a.fields}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset className={s.group}>
          <legend className={s.legendRow}>
            Ad account{many && <span>{assets.ad_accounts.length} found</span>}
          </legend>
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
              {x.read_only && <span className={s.tag}>Read-only</span>}
            </label>
          ))}
        </fieldset>
        <fieldset className={s.group}>
          <legend className={s.legendRow}>
            Facebook page{many && <span>{assets.pages.length} found</span>}
          </legend>
          {assets.pages.map((p) => (
            <label key={p.id} className={s.option}>
              <input
                type="radio"
                name="page"
                value={p.id}
                checked={pageId === p.id}
                disabled={!p.can_advertise}
                onChange={() => setPageId(p.id)}
              />
              <span className={s.optionText}>
                <strong>{p.name}</strong>
                <span>
                  {!p.can_advertise
                    ? "You can’t advertise for this Page"
                    : p.followers === null
                      ? "Facebook page"
                      : `${p.followers.toLocaleString("en-US")} followers`}
                </span>
              </span>
              {!p.can_advertise && <span className={s.tag}>No ad access</span>}
            </label>
          ))}
        </fieldset>
        {readOnly && (
          <p className={s.readOnlyNote}>
            <Info />
            <span>
              Greyed out means your Facebook role there is read-only. To use one, ask its admin to make you an <strong>Advertiser</strong>, then
              reconnect.
            </span>
          </p>
        )}
        <p className={a.alt} style={{ marginTop: 0 }}>
          Missing something?{" "}
          <button type="button" className={a.link} onClick={reconnect} disabled={busy !== null}>
            {busy === "reconnect" ? "Opening Facebook…" : "Reconnect Facebook"}
          </button>
        </p>
        {/* Continue stays on screen while a long list scrolls. */}
        <div className={s.pinBar}>
          {error && (
            <div className={a.pageError} role="alert">
              <span className={a.icon}>
                <AlertCircle />
              </span>
              <span>{error}</span>
            </div>
          )}
          {(!accountId || !pageId) && <p className={s.pinHint}>Pick an ad account and a Page to continue</p>}
          <button type="submit" className={a.primary} disabled={!accountId || !pageId} aria-busy={busy === "save"}>
            {busy === "save" ? (
              <>
                <Spinner />
                Saving…
              </>
            ) : (
              "Continue"
            )}
          </button>
        </div>
      </form>
    </>
  );
}

function accountLine(x: AdAccount): string {
  if (x.read_only) return "You can look, but not run ads";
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
  onHelp,
  back,
  account: chosen,
  page: chosenPage,
}: {
  assets: Assets;
  checking: boolean;
  stillMissing: boolean;
  onCheck: () => void;
  onHelp: () => void;
  back: ReactNode;
  /** The account and Page they picked, when "Add a card" is for an account they chose on the list. */
  account?: AdAccount;
  page?: Page;
}) {
  const miss = new Set(assets.missing);
  const copy = COPY[assets.missing.join(",")] ?? COPY["page,ad_account"]!;
  const account =
    chosen ?? assets.ad_accounts.find((x) => x.can_advertise && x.has_payment_method) ?? assets.ad_accounts.find((x) => x.can_advertise);
  const page = chosenPage ?? assets.pages.find((p) => p.can_advertise) ?? assets.pages[0];
  const cardLink = account
    ? `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${account.id.replace(/^act_/, "")}`
    : assets.create_links.payment_method;

  return (
    <>
      {back}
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
            action={miss.has("payment_method") && !miss.has("ad_account") ? { label: "Add card", href: cardLink } : undefined}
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
        {miss.has("payment_method") && !miss.has("page") ? (
          <p className={a.alt} style={{ marginTop: 0 }}>
            Stuck?{" "}
            <button type="button" className={a.link} onClick={onHelp}>
              Get help
            </button>
          </p>
        ) : (
          <div className={s.helpCard}>
            <MessageCircle />
            <span className={s.helpCardText}>
              <strong>Not sure how?</strong>
              <span>Our team can set it up with you.</span>
            </span>
            <button type="button" className={s.helpButton} onClick={onHelp}>
              Get help
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** Every ad account they have is read-only: they need Advertiser access, or a new account. */
function ReadOnlyView({ assets, onHelp, back }: { assets: Assets; onHelp: () => void; back: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useResetOnReturn(() => setBusy(false));
  const reconnect = async () => {
    if (busy) return;
    setBusy(true);
    const problem = await startFacebookConnect();
    if (problem) {
      setBusy(false);
      setError(problem);
    }
  };
  const one = assets.ad_accounts.length === 1;
  return (
    <>
      {back}
      <h1 className={`serif ${a.title}`}>{one ? "Your ad account is read-only" : "Your ad accounts are read-only"}</h1>
      <p className={a.lead}>Thrive needs to run ads for you, and your role on {one ? "this account" : "these accounts"} only lets you look.</p>
      <div className={a.fields}>
        <fieldset className={s.group} disabled>
          {assets.ad_accounts.map((x) => (
            <label key={x.id} className={s.option}>
              <input type="radio" name="ad_account" value={x.id} disabled />
              <span className={s.optionText}>
                <strong>{x.name}</strong>
                <span>{accountLine(x)}</span>
              </span>
              {x.read_only && <span className={s.tag}>Read-only</span>}
            </label>
          ))}
        </fieldset>
        <ol className={s.numbered}>
          <li>
            <span className={s.num}>1</span>
            <span className={s.checkText}>
              <strong>Ask the account’s admin for Advertiser access</strong>
              <span>In Meta Business Settings, under Ad accounts → People.</span>
            </span>
          </li>
          <li>
            <span className={s.num}>2</span>
            <span className={s.checkText}>
              <strong>Come back and reconnect Facebook</strong>
              <span>We’ll pick it up right away.</span>
            </span>
          </li>
        </ol>
        {error && (
          <div className={a.pageError} role="alert">
            <span className={a.icon}>
              <AlertCircle />
            </span>
            <span>{error}</span>
          </div>
        )}
        <button type="button" className={a.primary} onClick={reconnect} aria-busy={busy}>
          {busy ? (
            <>
              <Spinner />
              Opening Facebook…
            </>
          ) : (
            "Reconnect Facebook"
          )}
        </button>
        <a className={s.secondary} href={assets.create_links.ad_account} target="_blank" rel="noopener noreferrer">
          Make a new ad account
          <span className="visually-hidden"> (opens Facebook in a new tab)</span>
        </a>
      </div>
      <p className={a.alt}>
        Not sure who the admin is?{" "}
        <button type="button" className={a.link} onClick={onHelp}>
          We’ll help
        </button>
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

function plural(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? "" : "s"}`;
}
