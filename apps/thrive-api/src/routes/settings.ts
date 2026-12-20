import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { formatMoney, MAX_WEEKLY_MINOR } from "../lib/budget.js";
import { decrypt } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { MetaError } from "../lib/meta.js";
import { requireStep } from "../lib/onboarding.js";
import { parsePhone } from "../lib/presence.js";
import { requireUserId } from "../lib/session.js";
import { BudgetBody, LookupParams } from "../schemas.js";
import { budgetLimits } from "./budget.js";
import { placeFromInput, placeJson, startBusinessLookup } from "./business.js";
import { loadAssets } from "./facebook.js";

const FacebookBody = z
  .object({ page_id: z.string().min(1).optional(), ad_account_id: z.string().min(1).optional() })
  .refine((b) => b.page_id || b.ad_account_id, "Pick a page or an ad account.");
const NameBody = z.object({ name: z.string().trim().min(1, "Add your business name").max(120) });
const ListBody = z.object({ places: z.array(z.object({ id: z.string().min(1), listed: z.boolean() })).min(1).max(50) });
const FindBody = z.object({ text: z.string().trim().min(1, "Tell us where people can order").max(500) });

/**
 * Settings, for owners who finished setup. Every change here is to Thrive's own records:
 * nothing is created or changed on Facebook.
 */
export const settingsRoutes: FastifyPluginAsync = async (app) => {
  const { store, business: biz } = app.deps;

  async function readyUser(req: FastifyRequest): Promise<string> {
    const userId = requireUserId(req);
    const step = await store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    requireStep(step, "ready");
    return userId;
  }

  async function businessOf(userId: string) {
    const b = await biz.getBusiness(userId);
    if (!b) throw new ApiError(409, "no_business", "Tell us your business name first.");
    return b;
  }

  async function listed(businessId: string) {
    return (await biz.listPlaces(businessId)).filter((p) => p.confirmed);
  }

  function meta() {
    const m = app.deps.meta;
    if (!m) throw new ApiError(503, "not_configured", "Facebook isn't set up on the server yet.");
    return m;
  }

  app.get("/settings", async (req) => {
    const userId = await readyUser(req);
    const b = await businessOf(userId);
    const c = await store.getConnection(userId);

    // The Facebook profile name is only shown, never stored; the sentence reads "your Facebook" without it.
    let userName: string | null = null;
    if (c && app.deps.meta) {
      try {
        userName = (await app.deps.meta.client.me(decrypt(c.accessTokenEnc, app.deps.tokenKey))).name;
      } catch (err) {
        req.log.warn({ err }, "Facebook name lookup failed");
      }
    }

    const saved = await biz.getBudget(userId);
    let minCents: number | null = null;
    if (c?.adAccountId) minCents = (await budgetLimits(app, req, userId)).minWeekly;

    return {
      facebook: {
        connected: !!c,
        user_name: userName,
        page: c?.pageId ? { id: c.pageId, name: c.pageName ?? "your page" } : null,
        ad_account: c?.adAccountId
          ? { id: c.adAccountId, name: c.adAccountName ?? "your ad account", currency: c.adAccountCurrency ?? "USD" }
          : null,
      },
      business: { name: b.name },
      places: (await listed(b.id)).map(placeJson),
      budget: {
        weekly_amount_cents: saved?.weeklyCents ?? null,
        currency: saved?.currency ?? c?.adAccountCurrency ?? "USD",
        min_cents: minCents,
      },
    };
  });

  // Page or ad account picked in Settings. Only Thrive's saved choice changes.
  app.put("/settings/facebook", async (req) => {
    const userId = await readyUser(req);
    const body = FacebookBody.safeParse(req.body);
    if (!body.success) throw new ApiError(422, "invalid_selection", "Pick a page or an ad account.");
    const c = await store.getConnection(userId);
    if (!c) throw new ApiError(409, "not_connected", "Connect Facebook first.");

    const token = decrypt(c.accessTokenEnc, app.deps.tokenKey);
    const { adAccounts, pages } = await loadAssets(meta().client, token, req);
    const pageId = body.data.page_id ?? c.pageId;
    const accountId = body.data.ad_account_id ?? c.adAccountId;
    const page = pages.find((p) => p.id === pageId);
    const account = adAccounts.find((a) => a.id === accountId);
    if (!page || !account) {
      throw new ApiError(422, "invalid_selection", "We couldn’t find that on Facebook any more. Pick another.");
    }
    if (account.accountStatus !== 1 || !account.canAdvertise || !account.hasPaymentMethod) {
      throw new ApiError(422, "missing", `${account.name} can’t pay for ads yet. Add a payment method to it on Facebook first.`);
    }
    const budget = await biz.getBudget(userId);
    if (budget?.weeklyCents != null && budget.currency !== account.currency) {
      throw new ApiError(
        422,
        "currency_mismatch",
        `${account.name} pays in ${account.currency}, and your budget is in ${budget.currency}. Pick an account that pays in ${budget.currency}.`,
      );
    }
    await store.saveSelection(userId, {
      adAccountId: account.id,
      adAccountName: account.name,
      adAccountCurrency: account.currency,
      pageId: page.id,
      pageName: page.name,
    });
    return {
      page: { id: page.id, name: page.name },
      ad_account: { id: account.id, name: account.name, currency: account.currency },
    };
  });

  app.put("/settings/business", async (req) => {
    const userId = await readyUser(req);
    const body = NameBody.safeParse(req.body);
    if (!body.success) throw new ApiError(422, "name_invalid", body.error.issues[0]?.message ?? "Add your business name", "name");
    await businessOf(userId);
    await biz.renameBusiness(userId, body.data.name);
    return { name: body.data.name };
  });

  // Remove a place, Undo, or add the places picked after "Find it".
  app.put("/settings/places", async (req) => {
    const userId = await readyUser(req);
    const body = ListBody.safeParse(req.body);
    if (!body.success) throw new ApiError(422, "invalid_places", "Pick a place.");
    const b = await businessOf(userId);
    const all = await biz.listPlaces(b.id);
    const known = new Set(all.map((p) => p.id));
    if (body.data.places.some((p) => !known.has(p.id))) throw new ApiError(404, "not_found", "We couldn’t find that place.");

    const after = new Set(all.filter((p) => p.confirmed).map((p) => p.id));
    for (const p of body.data.places) (p.listed ? after.add(p.id) : after.delete(p.id));
    if (after.size === 0) {
      throw new ApiError(422, "last_place", "Your ads need somewhere to send people. Add another place first.");
    }
    const on = body.data.places.filter((p) => p.listed).map((p) => p.id);
    const off = body.data.places.filter((p) => !p.listed).map((p) => p.id);
    if (on.length) await biz.setListed(b.id, on, true);
    if (off.length) await biz.setListed(b.id, off, false);
    return { places: (await listed(b.id)).map(placeJson) };
  });

  /**
   * "Add a place": a link or phone number is checked at once; anything else starts a lookup with the text as a hint.
   * Found places are saved off the list until the owner picks them.
   */
  app.post("/settings/places/find", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const userId = await readyUser(req);
    const body = FindBody.safeParse(req.body);
    if (!body.success) throw new ApiError(422, "text_invalid", body.error.issues[0]?.message ?? "Tell us where", "text");
    const b = await businessOf(userId);
    const text = body.data.text;

    // One link or one phone number is checked at once; a description goes to a lookup.
    const single = parsePhone(text) || !/\s/.test(text) ? await placeFromInput(text, app.deps.fetchPage) : null;
    if (single) {
      const existing = await biz.listPlaces(b.id);
      const same = existing.find((p) => (single.phone ? p.phone === single.phone && !p.url : p.url === single.url));
      if (same) return { status: "done", found: [{ ...placeJson(same), listed: same.confirmed }] };
      const [place] = await biz.addPlaces(b.id, null, [{ ...single, checked: false }]);
      return { status: "done", found: [{ ...placeJson(place!), listed: false }] };
    }
    const lookupId = await startBusinessLookup(app, b, text);
    return reply.status(202).send({ status: "running", lookup_id: lookupId });
  });

  app.get("/settings/places/find/:id", async (req) => {
    const userId = await readyUser(req);
    const { id } = LookupParams.parse(req.params);
    const lookup = await biz.getLookup(id);
    if (!lookup || lookup.userId !== userId) throw new ApiError(404, "not_found", "We couldn’t find that search.");
    if (lookup.status === "queued" || lookup.status === "running") return { status: "running", found: [] };
    const found = (await biz.listPlaces(lookup.businessId)).filter((p) => p.lookupId === id && !p.confirmed);
    return { status: "done", found: found.map((p) => ({ ...placeJson(p), listed: false })) };
  });

  // Change on the weekly budget. The step stays where it is.
  app.put("/settings/budget", async (req) => {
    const userId = await readyUser(req);
    const parsed = BudgetBody.safeParse(req.body);
    if (!parsed.success) {
      throw new ApiError(422, "amount_invalid", parsed.error.issues[0]?.message ?? "Enter an amount, like 100.", "weekly_amount_cents");
    }
    const amount = parsed.data.weekly_amount_cents;
    let limits: { currency: string; minWeekly: number };
    try {
      limits = await budgetLimits(app, req, userId);
    } catch (err) {
      if (err instanceof MetaError) throw new ApiError(502, "meta_error", "Facebook isn’t responding. Try again in a moment.");
      throw err;
    }
    if (amount > MAX_WEEKLY_MINOR) {
      throw new ApiError(422, "amount_invalid", "That’s more than we can set. Check for an extra zero.", "weekly_amount_cents");
    }
    if (amount < limits.minWeekly) {
      throw new ApiError(
        422,
        "amount_too_low",
        `Meta needs at least ${formatMoney(limits.minWeekly, limits.currency)} a week for this ad account.`,
        "weekly_amount_cents",
        { min_cents: limits.minWeekly, currency: limits.currency },
      );
    }
    await businessOf(userId);
    await biz.saveBudget(userId, { weeklyCents: amount, currency: limits.currency, requestKey: null, at: app.deps.now?.() ?? new Date() });
    return { weekly_amount_cents: amount, currency: limits.currency };
  });
};
