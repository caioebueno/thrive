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
  ready: "/",
};

/**
 * Loads GET /v1/me. Sends a logged-out visitor to Log in, and someone on another step to that step's screen.
 * Returns null until the screen may show.
 */
export function useMe(allowed: (step: Step) => boolean): Me | null {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let live = true;
    api<Me>("/v1/me").then((res) => {
      if (!live) return;
      if (!res.ok) {
        router.replace("/login?error=not_signed_in");
      } else if (!allowed(res.data.onboarding.step)) {
        router.replace(STEP_PATH[res.data.onboarding.step]);
      } else {
        setMe(res.data);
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

/** Starts Facebook Login: asks thrive-api for the URL, then leaves for Facebook. Returns an error message on failure. */
export async function startFacebookConnect(): Promise<string | null> {
  const res = await api<{ auth_url: string }>("/v1/facebook/connect", { method: "POST" });
  if (!res.ok) return res.error.message;
  window.location.assign(res.data.auth_url);
  return null;
}
