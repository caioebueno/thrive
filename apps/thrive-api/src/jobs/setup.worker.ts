// Setup runs after the budget step while the owner sees "Setting up". On BullMQ in production (queue.ts).
//
// What it does on Meta:
// - Always: reads the ad accounts and Pages the person's token can see, to check the chosen ones still work.
// - Only when SETUP_CREATE_PAUSED_CAMPAIGN is on (off by default): makes one empty campaign, status PAUSED,
//   with no budget, ad sets or ads, so it can't deliver or spend. Never more than one per user.
// It never publishes ads or turns anything on.
import type { FastifyBaseLogger } from "fastify";
import type { BusinessStore } from "../lib/businessStore.js";
import { decrypt } from "../lib/crypto.js";
import type { Mailer } from "../lib/email.js";
import { MetaError, type MetaClient } from "../lib/meta.js";
import { STEP_PATH } from "../lib/onboarding.js";
import type { SetupStep, SetupStore } from "../lib/setupStore.js";
import type { AuthStore } from "../lib/store.js";

export const SETUP_QUEUE = "setup";

export interface SetupJob {
  setupId: string;
  attempt: number;
}

export interface SetupQueue {
  enqueue(job: SetupJob): Promise<void>;
}

export interface SetupDeps {
  setup: SetupStore;
  auth: AuthStore;
  business: BusinessStore;
  meta: MetaClient | null;
  tokenKey: string;
  mailer: Mailer | null;
  webUrl: string;
  /** SETUP_CREATE_PAUSED_CAMPAIGN. Off unless set. */
  createPausedCampaign: boolean;
  now?: () => Date;
  log?: FastifyBaseLogger;
  /** Starts reading the owner's Meta history once setup is ready. Not set: no read. */
  readMeta?: (userId: string) => Promise<void>;
}

/** Why setup stopped. The screen shows a message for each; all can be tried again. */
export type SetupError =
  | "reconnect"
  | "ad_account_missing"
  | "ad_account_inactive"
  | "no_payment_method"
  | "page_missing"
  | "meta_error"
  | "queue_unavailable"
  | "stalled"
  | "unknown";

class SetupFailure extends Error {
  constructor(readonly code: SetupError, readonly step: SetupStep) {
    super(code);
  }
}

export async function runSetup(deps: SetupDeps, job: SetupJob): Promise<void> {
  const now = () => deps.now?.() ?? new Date();
  const setup = await deps.setup.getById(job.setupId);
  // A later Try again replaced this run, or it already finished.
  if (!setup || setup.status !== "running" || setup.attempt !== job.attempt) return;

  const steps: SetupStep[] = [];
  try {
    const conn = await deps.auth.getConnection(setup.userId);
    if (!conn?.adAccountId || !conn.pageId) {
      throw new SetupFailure("ad_account_missing", { key: "meta_access", state: "failed", detail: "no ad account or page saved" });
    }
    const token = decrypt(conn.accessTokenEnc, deps.tokenKey);

    // 1. Check, read-only, that the ad account and Page picked earlier still work.
    if (deps.meta) {
      const [accounts, pages] = await metaCall(() => Promise.all([deps.meta!.adAccounts(token), deps.meta!.pages(token)]));
      const acct = accounts.find((a) => a.id === conn.adAccountId);
      if (!acct) throw new SetupFailure("ad_account_missing", { key: "meta_access", state: "failed", detail: conn.adAccountId });
      if (acct.accountStatus !== 1) {
        throw new SetupFailure("ad_account_inactive", { key: "meta_access", state: "failed", detail: `account_status ${acct.accountStatus}` });
      }
      if (!acct.hasPaymentMethod) throw new SetupFailure("no_payment_method", { key: "meta_access", state: "failed" });
      if (!pages.some((p) => p.id === conn.pageId)) throw new SetupFailure("page_missing", { key: "meta_access", state: "failed" });
      steps.push({ key: "meta_access", state: "done" });
    } else {
      steps.push({ key: "meta_access", state: "skipped", detail: "Meta not configured" });
    }

    // 2. A paused, empty campaign, only when the flag is on, and only once.
    if (!deps.createPausedCampaign) {
      steps.push({ key: "campaign", state: "skipped", detail: "SETUP_CREATE_PAUSED_CAMPAIGN is off" });
    } else if (setup.metaCampaignId) {
      steps.push({ key: "campaign", state: "skipped", detail: `already made ${setup.metaCampaignId}` });
    } else if (!deps.meta) {
      steps.push({ key: "campaign", state: "skipped", detail: "Meta not configured" });
    } else {
      const biz = await deps.business.getBusiness(setup.userId);
      const id = await metaCall(() => deps.meta!.createPausedCampaign(token, conn.adAccountId!, `Thrive · ${biz?.name ?? "Setup"}`));
      await deps.setup.update(setup.id, { metaCampaignId: id });
      steps.push({ key: "campaign", state: "done", detail: `${id} (PAUSED)` });
    }

    // 3. Done on Meta. The owner stays on "Setting up" until the team publishes their first plan
    //    (openFirstDay), so the step doesn't move here and the "ready" email waits too.
    await deps.setup.update(setup.id, { status: "ready", steps, finishedAt: now(), error: null });
    // Past ads and pixels, in the background: the agents need them for the first plan. A failure to start it doesn't touch setup.
    await deps.readMeta?.(setup.userId).catch((err) => deps.log?.warn({ err, setupId: setup.id }, "meta read did not start"));
  } catch (err) {
    const failure =
      err instanceof SetupFailure
        ? err
        : new SetupFailure(err instanceof MetaError ? "meta_error" : "unknown", {
            key: steps.some((s) => s.key === "meta_access") ? "campaign" : "meta_access",
            state: "failed",
            detail: (err as Error).message.slice(0, 200),
          });
    deps.log?.warn({ err, setupId: setup.id, code: failure.code }, "setup failed");
    await deps.setup.update(setup.id, { status: "failed", error: failure.code, steps: [...steps, failure.step], finishedAt: now() });
  }
}

/** Graph calls, with an expired token turned into "connect Facebook again". */
async function metaCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof MetaError && err.expired) {
      throw new SetupFailure("reconnect", { key: "meta_access", state: "failed", detail: "token expired" });
    }
    throw err;
  }
}

export type FirstDayDeps = Pick<SetupDeps, "setup" | "auth" | "mailer" | "webUrl" | "now" | "log">;

/**
 * The first plan was published: the owner leaves "Setting up" for the journal and gets the "ready" email.
 * Only from setting_up, so publishing again or for an owner already in the app does nothing. True when it moved the step.
 */
export async function openFirstDay(deps: FirstDayDeps, userId: string): Promise<boolean> {
  if ((await deps.auth.getStep(userId)) !== "setting_up") return false;
  await deps.auth.setStep(userId, "ready");
  const setup = await deps.setup.get(userId);
  await sendReadyEmail(deps, userId, setup?.id ?? null, setup?.steps ?? [], () => deps.now?.() ?? new Date());
  return true;
}

async function sendReadyEmail(deps: FirstDayDeps, userId: string, setupId: string | null, steps: SetupStep[], now: () => Date) {
  const me = await deps.auth.findMe(userId);
  if (!deps.mailer || !me) {
    if (setupId) await deps.setup.update(setupId, { steps: [...steps, { key: "email", state: "skipped", detail: "no mailer" }] });
    return;
  }
  try {
    await deps.mailer.sendSetupReady({
      to: me.email,
      businessName: me.business?.name ?? "your business",
      link: `${deps.webUrl}${STEP_PATH.ready}`,
    });
    if (setupId) await deps.setup.update(setupId, { emailedAt: now(), steps: [...steps, { key: "email", state: "done" }] });
  } catch (err) {
    deps.log?.warn({ err, setupId }, "setup ready email failed");
    if (setupId) await deps.setup.update(setupId, { steps: [...steps, { key: "email", state: "failed", detail: (err as Error).message.slice(0, 200) }] });
  }
}

/**
 * Runs setups in the same process. For tests and local runs. With `held`, jobs wait until `idle()`,
 * so a test can look at "Setting up" before it finishes.
 */
export function inlineSetupQueue(
  deps: SetupDeps,
  opts: { held?: boolean } = {},
): SetupQueue & { idle(): Promise<void>; jobs: SetupJob[] } {
  const waiting: SetupJob[] = [];
  const jobs: SetupJob[] = [];
  const running = new Set<Promise<void>>();
  const run = (job: SetupJob) => {
    const p = runSetup(deps, job).finally(() => running.delete(p));
    running.add(p);
  };
  return {
    jobs,
    async enqueue(job) {
      jobs.push(job);
      if (opts.held) waiting.push(job);
      else run(job);
    },
    async idle() {
      for (const job of waiting.splice(0)) run(job);
      while (running.size) await Promise.all(running);
    },
  };
}
