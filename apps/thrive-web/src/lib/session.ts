"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "./api";

export type Step = "connect_facebook" | "pick_assets" | "business" | "budget" | "setting_up" | "ready";

export interface Me {
  user: { id: string; email: string };
  business: { id: string; name: string } | null;
  onboarding: { step: Step; can_go_back: boolean };
}

/** The screen each onboarding step opens. Same table as thrive-api's STEP_PATH. */
export const STEP_PATH: Record<Step, string> = {
  connect_facebook: "/setup/connect",
  pick_assets: "/setup/pick",
  business: "/setup/business",
  budget: "/setup/budget",
  setting_up: "/setup/setting-up",
  // The app home. A placeholder until the daily feed exists.
  ready: "/journal",
};

// The last /v1/me answer, kept across setup screens so the next one can show at once.
let cachedMe: Me | null = null;

/** Call after the server moved the step (Continue, Back), before navigating. */
export function rememberStep(step: Step): void {
  if (cachedMe) cachedMe = { ...cachedMe, onboarding: { step, can_go_back: step === "connect_facebook" || step === "pick_assets" || step === "budget" } };
}

/**
 * Loads GET /v1/me. Sends a logged-out visitor to Log in, and someone on another step to that step's screen.
 * Returns null until the screen may show. When an earlier screen already loaded it, returns that at once
 * and checks again in the background.
 */
export function useMe(allowed: (step: Step) => boolean): Me | null {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(() => (cachedMe && allowed(cachedMe.onboarding.step) ? cachedMe : null));

  useEffect(() => {
    let live = true;
    api<Me>("/v1/me").then((res) => {
      if (!live) return;
      if (!res.ok) {
        cachedMe = null;
        router.replace("/login?error=not_signed_in");
        return;
      }
      cachedMe = res.data;
      if (!allowed(res.data.onboarding.step)) {
        router.replace(STEP_PATH[res.data.onboarding.step]);
      } else {
        setMe((prev) => (prev && sameMe(prev, res.data) ? prev : res.data));
      }
    });
    return () => {
      live = false;
    };
    // `allowed` is a fixed rule per screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  return me;
}

function sameMe(a: Me, b: Me): boolean {
  return (
    a.user.id === b.user.id &&
    a.onboarding.step === b.onboarding.step &&
    a.onboarding.can_go_back === b.onboarding.can_go_back &&
    a.business?.name === b.business?.name
  );
}

/** Starts Facebook Login: asks thrive-api for the URL, then leaves for Facebook. Returns an error message on failure. */
export async function startFacebookConnect(): Promise<string | null> {
  const res = await api<{ auth_url: string }>("/v1/facebook/connect", { method: "POST" });
  if (!res.ok) return res.error.message;
  window.location.assign(res.data.auth_url);
  return null;
}

/**
 * Runs `reset` when the browser shows this page again from its back/forward cache,
 * e.g. after they open Facebook and press Back. The page comes back exactly as it was
 * left, so a button that said "Opening Facebook…" would stay busy and block the screen.
 */
export function useResetOnReturn(reset: () => void) {
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) reset();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
    // reset only sets state, so the first one is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
