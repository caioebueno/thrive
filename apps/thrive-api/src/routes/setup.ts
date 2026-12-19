import type { FastifyBaseLogger, FastifyInstance, FastifyPluginAsync } from "fastify";
import { ApiError } from "../lib/errors.js";
import { back, canGoBack, requireStep } from "../lib/onboarding.js";
import { shownStep } from "../lib/shownStep.js";
import type { SetupRecord } from "../lib/setupStore.js";
import { requireUserId } from "../lib/session.js";
import type { SetupError } from "../jobs/setup.worker.js";

/** A run with no answer after this long is shown as failed, so Try again is offered. */
const STALLED_AFTER_MS = 10 * 60_000;

/** What the Setting up screen says when setup stops. Never blames the owner, and says what to do. */
const MESSAGES: Record<SetupError, string> = {
  reconnect: "Facebook stopped letting us in to your ad account. Try again, and if it keeps happening, contact us through Help.",
  ad_account_missing: "We can’t see the ad account you picked anymore. Check it in Meta, then try again.",
  ad_account_inactive: "Meta isn’t letting this ad account run ads right now. Check it in Meta, then try again.",
  no_payment_method: "Your ad account needs a payment method. Add one in Meta, then try again.",
  page_missing: "We can’t reach your Facebook Page anymore. Check that you still manage it, then try again.",
  meta_error: "Facebook isn’t responding. Try again in a moment.",
  queue_unavailable: "We couldn’t start setting up. Try again in a moment.",
  stalled: "Setting up is taking longer than it should. Try again.",
  unknown: "Something went wrong on our side. Try again in a moment.",
};

/** Starts setup (or runs it again) and queues the job. If the queue can't take it, setup shows as failed. */
export async function startSetup(app: FastifyInstance, userId: string, log: FastifyBaseLogger): Promise<SetupRecord> {
  const { setup, setups } = app.deps;
  const now = app.deps.now?.() ?? new Date();
  const s = await setup.start(userId, now);
  try {
    await setups.enqueue({ setupId: s.id, attempt: s.attempt });
  } catch (err) {
    log.error({ err, setupId: s.id }, "setup enqueue failed");
    await setup.update(s.id, { status: "failed", error: "queue_unavailable", finishedAt: now });
    return { ...s, status: "failed", error: "queue_unavailable" };
  }
  return s;
}

export const setupRoutes: FastifyPluginAsync = async (app) => {
  const now = () => app.deps.now?.() ?? new Date();

  /** Back on steps 2 and 3: returns to the step before. */
  app.post("/setup/back", async (req) => {
    const userId = requireUserId(req);
    const step = await app.deps.store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    if (!canGoBack(step)) {
      throw new ApiError(409, "wrong_step", `This action is not available on step "${step}"`, undefined, { step });
    }
    const prev = back(step);
    await app.deps.store.setStep(userId, prev);
    return { step: prev };
  });

  /** Polled by Setting up. `ready` once the step has moved on; the screen then opens the app. */
  app.get("/setup", async (req) => {
    const userId = requireUserId(req);
    const me = await app.deps.store.findMe(userId);
    if (!me) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    requireStep(me.step, "setting_up", "ready");

    let s = await app.deps.setup.get(userId);
    // On setting_up with no setup yet (the budget was saved before setup existed): start it now.
    if (!s && me.step === "setting_up") s = await startSetup(app, userId, req.log);
    if (s?.status === "running" && now().getTime() - s.startedAt.getTime() > STALLED_AFTER_MS) {
      await app.deps.setup.update(s.id, { status: "failed", error: "stalled", finishedAt: now() });
      s = { ...s, status: "failed", error: "stalled" };
    }

    const step = await shownStep(app.deps.journal, me.step, me.business?.id ?? null);
    const status = step === "ready" ? "ready" : s?.status === "failed" ? "failed" : "running";
    const code = (s?.error ?? "unknown") as SetupError;
    return {
      status,
      business_name: me.business?.name ?? null,
      notify_email: me.email,
      error: status === "failed" ? { code, message: MESSAGES[code] ?? MESSAGES.unknown } : null,
    };
  });

  /** Try again, only after a failure. */
  app.post("/setup/retry", async (req, reply) => {
    const userId = requireUserId(req);
    const step = await app.deps.store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    requireStep(step, "setting_up");
    const s = await app.deps.setup.get(userId);
    if (s && s.status !== "failed") {
      throw new ApiError(409, "not_failed", "Setting up is still going. There’s nothing to try again yet.");
    }
    const started = await startSetup(app, userId, req.log);
    return reply.status(202).send({ status: started.status });
  });
};
