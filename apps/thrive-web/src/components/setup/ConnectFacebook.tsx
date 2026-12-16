"use client";

import Link from "next/link";
import { useState } from "react";
import { startFacebookConnect, useMe } from "@/lib/session";
import { AlertCircle, Spinner } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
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

export function ConnectFacebook({ reason }: { reason?: ConnectReason }) {
  // Someone already on Pick lands here only when a reconnect failed.
  const me = useMe((step) => step === "connect_facebook" || (step === "pick_assets" && Boolean(reason)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
          {failed ? "Try again" : "Continue with Facebook"}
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
        <h1 className={`serif ${a.title}`}>We couldn’t connect</h1>
        <p className={a.lead}>{failed.lead}</p>
        <div className={a.fields}>
          {pageError}
          {button}
          <p className={a.fine}>{failed.hint}</p>
        </div>
        <p className={a.alt}>
          Still stuck?{" "}
          <Link className={a.link} href="/help">
            Get help
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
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
        <p className={a.fine}>You can disconnect any time in Settings or in Facebook.</p>
      </div>
      <p className={a.alt}>
        No ad account yet?{" "}
        <button type="button" className={a.link} onClick={connect} disabled={busy}>
          We’ll help you make one
        </button>
      </p>
    </>
  );
}
