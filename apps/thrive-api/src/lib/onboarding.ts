import { ApiError } from "./errors.js";

export const STEPS = [
  "connect_facebook",
  "pick_assets",
  "business",
  "budget",
  "setting_up",
  "ready",
] as const;

export type Step = (typeof STEPS)[number];

export function stepIndex(step: Step): number {
  return STEPS.indexOf(step);
}

/** Throws 409 step_mismatch unless the user is on one of the allowed steps. */
export function requireStep(current: Step, ...allowed: Step[]): void {
  if (!allowed.includes(current)) {
    throw new ApiError(409, "wrong_step", `This action is not available on step "${current}"`, undefined, {
      step: current,
    });
  }
}

/** Next step after `current`; `ready` stays `ready`. */
export function advance(current: Step): Step {
  const next = STEPS[stepIndex(current) + 1];
  return next ?? current;
}

/** Previous step for Back on steps 2 and 3; never goes before connect_facebook or out of setting_up/ready. */
export function back(current: Step): Step {
  if (current === "setting_up" || current === "ready") return current;
  return STEPS[Math.max(0, stepIndex(current) - 1)] ?? current;
}

/** Back is offered on steps 2 and 3 (Your business, Budget). */
export function canGoBack(step: Step): boolean {
  return step === "business" || step === "budget";
}

/** thrive-web route that each onboarding step opens. */
export const STEP_PATH: Record<Step, string> = {
  connect_facebook: "/setup/connect",
  pick_assets: "/setup/pick",
  business: "/setup/business",
  budget: "/setup/budget",
  setting_up: "/setup/setting-up",
  // The app home. A placeholder until the daily feed exists.
  ready: "/journal",
};
