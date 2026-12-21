"use client";

import { useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import type { Me } from "@/lib/session";
import { Check } from "../icons";
import a from "../auth/auth.module.css";
import s from "./setup.module.css";
import { BackButton, BusyLabel, ErrorLine, TextField } from "./parts";

/** Why someone asked Thrive to call them. Same reasons as POST /v1/support/requests. */
export type HelpReason = "business_not_found" | "no_sales_channel" | "no_ad_account" | "no_facebook_page";

/** Help asked for on this device, so a reload shows "We'll be in touch" again. */
export const helpKey = (userId: string, reason: HelpReason) => `thrive.help.${userId}.${reason}`;
export function helpAsked(userId: string, reason: HelpReason): boolean {
  try {
    return localStorage.getItem(helpKey(userId, reason)) === "1";
  } catch {
    return false;
  }
}

const HELP_COPY: Record<HelpReason, { lead: string; promise: string; sent: string }> = {
  business_not_found: {
    lead: "Thrive needs to find your business online to send customers to it.",
    promise: "Someone from Thrive will contact you within one business day to help you finish setting up.",
    sent: "Someone from Thrive will contact you within one business day to find your business together.",
  },
  no_ad_account: {
    lead: "Ads need an ad account in Facebook. We’ll make one with you.",
    promise: "Someone from Thrive will contact you within one business day and create your ad account with you. It takes about 10 minutes.",
    sent: "Someone from Thrive will contact you within one business day to create your ad account with you.",
  },
  no_facebook_page: {
    lead: "Ads need a Facebook Page to show under. We’ll make one with you.",
    promise: "Someone from Thrive will contact you within one business day and create your Page with you. It takes about 10 minutes.",
    sent: "Someone from Thrive will contact you within one business day to create your Facebook Page with you.",
  },
  no_sales_channel: {
    lead: "Thrive needs a place where customers can buy from you to send them there.",
    promise: "Someone from Thrive will contact you within one business day to find the best place for your ads to send people.",
    sent: "Someone from Thrive will contact you within one business day to set up where your ads send people.",
  },
};

/** "Let’s set this up together": name and phone, both required. Thrive calls or texts them. */
export function HelpView({ reason, me, onBack, onSent }: { reason: HelpReason; me: Me; onBack?: () => void; onSent: () => void }) {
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

/** "We’ll be in touch", after a help request. */
export function HelpSentView({ reason }: { reason: HelpReason }) {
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
