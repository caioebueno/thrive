"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { AlertCircle, LogOut } from "../icons";
import { BudgetSection } from "./BudgetSection";
import { BusinessSection } from "./BusinessSection";
import { FacebookSection, type ReturnFromFacebook } from "./FacebookSection";
import type { Settings } from "./types";
import { Spin } from "./ui";
import s from "./settings.module.css";

/** Settings, as on the Settings-Page design: what Thrive uses to run the ads, each part changed in place. */
export function SettingsScreen() {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returned, setReturned] = useState<ReturnFromFacebook>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    // Back from Facebook Login started here: note how it went, then drop it from the address.
    const params = new URLSearchParams(window.location.search);
    const fb = params.get("facebook");
    if (fb) {
      setReturned(fb === "connected" ? "connected" : "failed");
      window.history.replaceState(null, "", "/settings");
    }
    let live = true;
    api<Settings>("/v1/settings").then((res) => {
      if (!live) return;
      if (res.ok) setSettings(res.data);
      else setError(res.error.message);
    });
    return () => {
      live = false;
    };
  }, []);

  const logOut = async () => {
    setLeaving(true);
    await api("/v1/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  return (
    <div className={s.main}>
      <div className={s.grid}>
        <div aria-hidden="true" />
        <div className={s.col}>
          <header className={s.head}>
            <h1 className={`${s.ttl} ${s.h1}`}>Settings</h1>
            <p className={s.lead}>What Thrive uses to run your ads.</p>
          </header>

          {error ? (
            <p className={`${s.note} ${s.err}`} role="alert">
              <AlertCircle /> {error}
            </p>
          ) : !settings ? (
            <div className={`${s.note} ${s.loading}`} role="status">
              <Spin green /> Loading your settings…
            </div>
          ) : (
            <>
              <FacebookSection
                settings={settings}
                returned={returned}
                onChange={(facebook) => setSettings({ ...settings, facebook })}
              />
              <BusinessSection
                settings={settings}
                onName={(name) => setSettings({ ...settings, business: { name } })}
                onPlaces={(places) => setSettings((cur) => (cur ? { ...cur, places } : cur))}
              />
              <BudgetSection budget={settings.budget} onSaved={(budget) => setSettings({ ...settings, budget })} />
            </>
          )}

          <div className={s.section}>
            <button type="button" className={s.lo} onClick={logOut} disabled={leaving}>
              <LogOut /> Log out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
