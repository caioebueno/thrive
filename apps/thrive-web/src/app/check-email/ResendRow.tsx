"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertCircle, Check } from "@/components/Icons";
import { sendMagicLink } from "@/lib/api";

type State = "idle" | "sending" | "sent" | "error";

export function ResendRow({ email, intent }: { email: string; intent: "login" | "signup" }) {
  const [st, setSt] = useState<State>("idle");

  async function resend() {
    if (!email || st === "sending") return;
    setSt("sending");
    try {
      await sendMagicLink(email, intent);
      setSt("sent");
    } catch {
      setSt("error");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, minHeight: 20 }}>
        {st === "sent" ? (
          <span role="status" style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 14, color: "var(--green)", fontWeight: 500 }}>
            <Check />Sent. Check your inbox.
          </span>
        ) : (
          <button type="button" className="lk" onClick={resend} disabled={!email || st === "sending"}>
            {st === "sending" ? "Sending…" : "Resend link"}
          </button>
        )}
        <span aria-hidden="true" style={{ color: "var(--grey)" }}>·</span>
        <Link className="lk" href={intent === "signup" ? "/signup" : "/login"}>Use a different email</Link>
      </div>
      {st === "error" && (
        <p role="alert" className="help-err" style={{ margin: 0 }}><AlertCircle size={14} />We couldn’t send the link. Try again in a moment.</p>
      )}
    </div>
  );
}
