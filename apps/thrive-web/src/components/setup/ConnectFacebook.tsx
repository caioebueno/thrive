"use client";

import { useEffect, useState } from "react";
import { startFacebookConnect, useMe, useResetOnReturn, type Me } from "@/lib/session";
import { AlertCircle, MessageCircle, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
import { HelpSentView, HelpView, helpAsked } from "./HelpRequest";
import { BackButton, useStepBack } from "./parts";
import { StepLoading } from "./StepLoading";

/** Why GET /v1/facebook/callback sent the person back here. */
export type ConnectReason = "denied" | "missing_permissions" | "meta_error" | "expired";

const FAILED: Record<ConnectReason, { lead: string; hint: string }> = {
  missing_permissions: {
    lead: "Facebook didn’t give us access to an ad account. This usually means a box was unchecked.",
    hint: "When Facebook asks, keep your ad account and page selected.",
  },
  denied: {
    lead: "Facebook was closed before it finished connecting.",
    hint: "When you’re ready, try again and finish the steps in Facebook.",
  },
  meta_error: {
    lead: "Facebook isn’t responding. Try again in a moment.",
    hint: "Nothing was changed in your Facebook account.",
  },
  expired: {
    lead: "That took a little too long, so we stopped waiting.",
    hint: "Try again and finish the steps in Facebook within 15 minutes.",
  },
};

/** useStepBack needs a Me before /v1/me answers; Back isn't shown until it does. */
const FALLBACK_ME: Me = { user: { id: "", email: "" }, business: null, onboarding: { step: "connect_facebook", can_go_back: false } };

export function ConnectFacebook({ reason }: { reason?: ConnectReason }) {
  // Someone already on Pick lands here only when a reconnect failed.
  const me = useMe((step) => step === "connect_facebook" || (step === "pick_assets" && Boolean(reason)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Help me create one": no ad account yet, so Thrive calls them and makes one with them.
  const [help, setHelp] = useState<"form" | "sent" | null>(null);
  const back = useStepBack(me ?? FALLBACK_ME, setError);
  useResetOnReturn(() => setBusy(false));

  useEffect(() => {
    if (me && helpAsked(me.user.id, "no_ad_account")) setHelp("sent");
  }, [me]);

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const problem = await startFacebookConnect();
    // On success the browser is already leaving for Facebook; keep the button busy.
    if (problem) {
      setBusy(false);
      setError(problem);
    }
  };

  if (!me) return <StepLoading />;
  if (help === "sent") return <HelpSentView reason="no_ad_account" />;
  if (help === "form") return <HelpView reason="no_ad_account" me={me} onBack={() => setHelp(null)} onSent={() => setHelp("sent")} />;

  const failed = reason ? FAILED[reason] : null;

  const button = (
    <button type="button" className={s.facebook} onClick={connect} aria-busy={busy}>
      {busy ? (
        <>
          <Spinner />
          Opening Facebook…
        </>
      ) : (
        <>
          <span className={s.fbMark} aria-hidden="true">
            f
          </span>
          {failed ? "Try again" : "Connect your ad account"}
        </>
      )}
    </button>
  );

  const pageError = error && (
    <div className={a.pageError} role="alert">
      <span className={a.icon}>
        <AlertCircle />
      </span>
      <span>{error}</span>
    </div>
  );

  if (failed) {
    return (
      <>
        {back.goBack && <BackButton onClick={back.goBack} disabled={busy || back.busy} />}
        <h1 className={`serif ${a.title}`}>We couldn’t connect</h1>
        <p className={a.lead}>{failed.lead}</p>
        <div className={a.fields}>
          {pageError}
          {button}
          <p className={a.fine}>{failed.hint}</p>
        </div>
      </>
    );
  }

  return (
    <>
      {back.goBack && <BackButton onClick={back.goBack} disabled={busy || back.busy} />}
      <h1 className={`serif ${a.title}`}>Connect your Facebook ads</h1>
      <p className={a.lead}>Thrive runs your ads through your own Facebook account. You keep full control.</p>
      <div className={a.fields}>
        <ul className={s.can}>
          <li>
            <span className={s.yes} aria-label="Can">
              ✓
            </span>
            See how your ads are doing
          </li>
          <li>
            <span className={s.yes} aria-label="Can">
              ✓
            </span>
            Create, pause and adjust ads
          </li>
          <li>
            <span className={s.no} aria-label="Can’t">
              ✕
            </span>
            Post on your page or read messages
          </li>
          <li>
            <span className={s.no} aria-label="Can’t">
              ✕
            </span>
            Spend more than the budget you set
          </li>
        </ul>
        {pageError}
        {button}
        <p className={s.or}>or</p>
        <button type="button" className={`${s.secondary} ${s.helpOutline}`} onClick={() => setHelp("form")} disabled={busy}>
          <MessageCircle />
          Help me create one
        </button>
        <p className={a.fine}>You can disconnect any time in Settings or in Facebook.</p>
      </div>
    </>
  );
}
