import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import { FALLBACK_MIN_DAILY, formatMoney, MAX_WEEKLY_MINOR, suggestedWeekly, weeklyMin } from "../lib/budget.js";
import { decrypt } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { requireStep, type Step } from "../lib/onboarding.js";
import { requireUserId } from "../lib/session.js";
import { BudgetBody } from "../schemas.js";
import { startSetup } from "./setup.js";

const FIELD = "weekly_amount_cents";

export const budgetRoutes: FastifyPluginAsync = async (app) => {
  const { store, business: biz } = app.deps;
  const now = () => app.deps.now?.() ?? new Date();

  async function stepOf(req: FastifyRequest): Promise<{ userId: string; step: Step }> {
    const userId = requireUserId(req);
    const step = await store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    return { userId, step };
  }

  const limits = (req: FastifyRequest, userId: string) => budgetLimits(app, req, userId);

  /** What "Set your budget" opens with: the saved amount, or a suggestion, in the ad account's currency. */
  app.get("/budget", async (req) => {
    const { userId } = await stepOf(req);
    const saved = await biz.getBudget(userId);
    const { currency, minWeekly } = await limits(req, userId);
    return {
      weekly_amount_cents: saved?.weeklyCents ?? null,
      suggested_cents: suggestedWeekly(minWeekly, currency),
      min_cents: minWeekly,
      currency,
    };
  });

  // Start setting up. Saves the weekly budget and moves the step to setting_up.
  app.put("/budget", async (req) => {
    const { userId, step } = await stepOf(req);
    const key = idempotencyKey(req);

    // A double tap, or a retry after a lost response: same key, already saved.
    if (step !== "budget" && key) {
      const saved = await biz.getBudget(userId);
      if (saved?.requestKey === key && saved.weeklyCents !== null) {
        return { weekly_amount_cents: saved.weeklyCents, currency: saved.currency, step };
      }
    }
    requireStep(step, "budget");

    const parsed = BudgetBody.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(422, "amount_invalid", parsed.error.issues[0]?.message ?? "Enter an amount, like 100.", FIELD);
    }
    const amount = parsed.data.weekly_amount_cents;
    const { currency, minWeekly } = await limits(req, userId);
    if (amount > MAX_WEEKLY_MINOR) {
      throw new ApiError(422, "amount_invalid", "That’s more than we can set. Check for an extra zero.", FIELD);
    }
    if (amount < minWeekly) {
      throw new ApiError(
        422,
        "amount_too_low",
        `Meta needs at least ${formatMoney(minWeekly, currency)} a week for this ad account.`,
        FIELD,
        { min_cents: minWeekly, currency },
      );
    }
    if (!(await biz.getBusiness(userId))) throw new ApiError(409, "no_business", "Tell us your business name first.");

    await biz.saveBudget(userId, { weeklyCents: amount, currency, requestKey: key, at: now() });
    await store.setStep(userId, "setting_up");
    await startSetup(app, userId, req.log);
    return { weekly_amount_cents: amount, currency, step: "setting_up" as const };
  });
};

/** The ad account's currency and weekly minimum. Falls back to 1.00 a day when Meta doesn't answer. */
export async function budgetLimits(
  app: FastifyInstance,
  req: FastifyRequest,
  userId: string,
): Promise<{ currency: string; minWeekly: number }> {
  const c = await app.deps.store.getConnection(userId);
  if (!c?.adAccountId) throw new ApiError(409, "not_connected", "Pick an ad account first.");
  const currency = c.adAccountCurrency ?? "USD";
  let minDaily: number | null = null;
  if (app.deps.meta) {
    try {
      minDaily = await app.deps.meta.client.minDailyBudget(decrypt(c.accessTokenEnc, app.deps.tokenKey), c.adAccountId);
    } catch (err) {
      req.log.warn({ err }, "Meta min_daily_budget failed; using the fallback minimum");
    }
  }
  return { currency, minWeekly: weeklyMin(minDaily ?? FALLBACK_MIN_DAILY) };
}

function idempotencyKey(req: FastifyRequest): string | null {
  const raw = req.headers["idempotency-key"];
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return v && v.length <= 200 ? v : null;
}
