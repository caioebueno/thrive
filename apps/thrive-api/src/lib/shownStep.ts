import type { JournalStore } from "../journal/store.js";
import type { Step } from "./onboarding.js";

/**
 * The step the owner's screens follow. An owner stays on Setting up until their first plan is published,
 * even if the saved step already says ready (owners who finished setup before that rule existed).
 */
export async function shownStep(journal: JournalStore, step: Step, businessId: string | null): Promise<Step> {
  if (step !== "ready") return step;
  if (!businessId) return "setting_up";
  const published = await journal.list(businessId, { status: "published", take: 60 });
  return published.some((e) => e.kind === "first_plan") ? "ready" : "setting_up";
}
