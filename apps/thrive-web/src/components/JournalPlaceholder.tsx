"use client";

import { useMe } from "@/lib/session";
import a from "./auth/auth.module.css";
import { StepLoading } from "./setup/StepLoading";

/** Stands in for the daily feed: says plainly that this page is still to come. */
export function JournalPlaceholder() {
  const me = useMe((step) => step === "ready");
  if (!me) return <StepLoading />;
  return (
    <>
      <h1 className={`serif ${a.title}`}>You’re all set up</h1>
      <p className={a.lead}>
        Your journal for <strong>{me.business?.name ?? "your business"}</strong> will show here. We’re still building this page.
      </p>
    </>
  );
}
