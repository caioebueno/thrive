import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { decrypt, encrypt, randomToken } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { facebookLoginUrl, MetaError, type MetaAdAccount, type MetaClient, type MetaPage } from "../lib/meta.js";
import { requireStep, type Step } from "../lib/onboarding.js";
import { requireUserId, sessionUserId } from "../lib/session.js";

const STATE_TTL_MS = 15 * 60 * 1000;
/** Without this Thrive can't create or change ads. Missing it shows "Facebook didn't give us access to an ad account". */
const REQUIRED_PERMISSIONS = ["ads_management"];
/** Steps a new connection may move back to Pick from. Later steps keep their place. */
const EARLY_STEPS: Step[] = ["connect_facebook", "pick_assets"];

export type ConnectFailure = "denied" | "missing_permissions" | "meta_error" | "expired";
export type Missing = "page" | "ad_account" | "payment_method";

const SelectionBody = z.object({ ad_account_id: z.string().min(1), page_id: z.string().min(1) });

export const facebookRoutes: FastifyPluginAsync = async (app) => {
  const { store, webUrl } = app.deps;
  const now = () => app.deps.now?.() ?? new Date();
  // Facebook sends people back to the web app's own address, so the session cookie (set on that domain) comes along.
  const redirectUri = `${webUrl}/api/v1/facebook/callback`;

  function meta() {
    const m = app.deps.meta;
    if (!m) {
      throw new ApiError(503, "not_configured", "Facebook isn't set up on the server yet.", undefined, { key: "META_APP_ID" });
    }
    return m;
  }

  async function tokenFor(userId: string): Promise<string> {
    const c = await store.getConnection(userId);
    if (!c) throw new ApiError(409, "not_connected", "Connect Facebook first.");
    return decrypt(c.accessTokenEnc, app.deps.tokenKey);
  }

  // Continue with Facebook, Try again, Reconnect Facebook.
  app.post("/facebook/connect", async (req) => {
    const userId = requireUserId(req);
    const m = meta();
    const state = app.signCookie(`${userId}.${now().getTime() + STATE_TTL_MS}.${randomToken(12)}`);
    return {
      auth_url: facebookLoginUrl({ appId: m.appId, configId: m.configId, redirectUri, state, version: m.graphVersion }),
    };
  });

  // Facebook sends the browser here after the person approves or cancels.
  app.get("/facebook/callback", async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    const userId = sessionUserId(req);
    if (!userId) return reply.redirect(`${webUrl}/login?error=not_signed_in`);
    // Someone already set up came from Settings ("use a different Facebook account"): send them back there.
    const fromSettings = (await store.getStep(userId)) === "ready";
    const fail = (reason: ConnectFailure) =>
      reply.redirect(fromSettings ? `${webUrl}/settings?facebook=${reason}` : `${webUrl}/setup/connect?reason=${reason}`);
    if (q.error) return fail("denied");
    if (!q.code || !validState(app, q.state, userId, now())) return fail("expired");

    const m = app.deps.meta;
    if (!m) {
      req.log.error("Facebook callback reached but META_* keys are not set");
      return fail("meta_error");
    }

    try {
      const token = await m.client.exchangeCode(q.code, redirectUri);
      const user = await m.client.me(token.token);
      if (REQUIRED_PERMISSIONS.some((p) => !user.granted.includes(p))) {
        req.log.info({ granted: user.granted, declined: user.declined }, "Facebook connect missing permissions");
        return fail("missing_permissions");
      }
      await store.saveConnection(userId, {
        metaUserId: user.id,
        accessTokenEnc: encrypt(token.token, app.deps.tokenKey),
        tokenExpiresAt: token.expiresAt,
        scopes: user.granted,
      });
      if (fromSettings) return reply.redirect(`${webUrl}/settings?facebook=connected`);
      const step = await store.getStep(userId);
      if (step && EARLY_STEPS.includes(step)) await store.setStep(userId, "pick_assets");
      return reply.redirect(`${webUrl}/setup/pick`);
    } catch (err) {
      req.log.error({ err }, "Facebook connect failed");
      return fail("meta_error");
    }
  });

  // Pick ad account and page, and the Missing screens. ?refresh=1 is "I've done it, check again".
  app.get("/facebook/assets", async (req) => {
    const userId = requireUserId(req);
    const client = meta().client;
    const token = await tokenFor(userId);
    const { adAccounts, pages } = await loadAssets(client, token, req);
    const usable = adAccounts.filter((a) => a.accountStatus === 1 && a.canAdvertise);
    const usablePages = pages.filter((p) => p.canAdvertise);
    const first = usable[0] ?? adAccounts[0];
    return {
      ad_accounts: adAccounts.map((a) => ({
        id: a.id,
        name: a.name,
        currency: a.currency,
        last_spend_at: a.lastSpendAt?.toISOString() ?? null,
        has_payment_method: a.hasPaymentMethod,
        payment_label: a.paymentLabel,
        can_advertise: a.accountStatus === 1 && a.canAdvertise,
        /** Turned on, but the person's role only lets them look. Shown greyed out with "Read-only". */
        read_only: !a.canAdvertise,
      })),
      pages: pages.map((p) => ({ id: p.id, name: p.name, followers: p.followers, can_advertise: p.canAdvertise })),
      missing: missingFor(usable, usablePages),
      create_links: {
        page: "https://www.facebook.com/pages/create",
        ad_account: "https://business.facebook.com/settings/ad-accounts",
        payment_method: first
          ? `https://business.facebook.com/billing_hub/payment_settings/?asset_id=${first.id.replace(/^act_/, "")}`
          : "https://business.facebook.com/billing_hub/payment_settings/",
      },
    };
  });

  // Continue on Pick.
  app.put("/facebook/selection", async (req) => {
    const userId = requireUserId(req);
    const step = await store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    requireStep(step, "pick_assets");
    const body = SelectionBody.safeParse(req.body);
    if (!body.success) throw new ApiError(422, "invalid_selection", "Choose an ad account and a page.");

    const client = meta().client;
    const token = await tokenFor(userId);
    const { adAccounts, pages } = await loadAssets(client, token, req);
    const account = adAccounts.find((a) => a.id === body.data.ad_account_id);
    const page = pages.find((p) => p.id === body.data.page_id);
    if (!account || !page) {
      throw new ApiError(422, "invalid_selection", "We couldn’t find that account or page any more. Check again.");
    }
    const missing: Missing[] = [];
    if (!account.canAdvertise || !page.canAdvertise) {
      throw new ApiError(422, "read_only", "Your Facebook role there only lets you look. Pick another, or ask its admin for Advertiser access.");
    }
    if (account.accountStatus !== 1) missing.push("ad_account");
    else if (!account.hasPaymentMethod) missing.push("payment_method");
    if (missing.length) {
      throw new ApiError(422, "missing", "This ad account can’t run ads yet.", undefined, { missing });
    }

    await store.saveSelection(userId, {
      adAccountId: account.id,
      adAccountName: account.name,
      adAccountCurrency: account.currency,
      pageId: page.id,
      pageName: page.name,
    });
    await store.setStep(userId, "budget");
    return { step: "budget" };
  });

  // Disconnect, from Settings later. Revoking in Facebook is best effort; the stored token is always removed.
  app.delete("/facebook", async (req, reply) => {
    const userId = requireUserId(req);
    const c = await store.getConnection(userId);
    if (c && app.deps.meta) {
      try {
        await app.deps.meta.client.revoke(decrypt(c.accessTokenEnc, app.deps.tokenKey));
      } catch (err) {
        req.log.warn({ err }, "Facebook revoke failed; removing the stored token anyway");
      }
    }
    await store.deleteConnection(userId);
    const step = await store.getStep(userId);
    if (step === "pick_assets" || step === "budget") await store.setStep(userId, "connect_facebook");
    // TODO: pause Thrive's ads once ads exist (setting_up / ready).
    return reply.status(204).send();
  });
};

/** state = signed "userId.expiresMs.nonce". Tied to the session so a forged callback can't attach someone else's Facebook. */
function validState(app: FastifyInstance, state: string | undefined, userId: string, now: Date): boolean {
  if (!state) return false;
  const r = app.unsignCookie(state);
  if (!r.valid || !r.value) return false;
  const [stateUser, exp] = r.value.split(".");
  return stateUser === userId && Number(exp) > now.getTime();
}

type AccountWithSpend = MetaAdAccount & { lastSpendAt: Date | null };

export async function loadAssets(client: MetaClient, token: string, req: FastifyRequest) {
  try {
    const [accounts, pages] = await Promise.all([client.adAccounts(token), client.pages(token)]);
    const adAccounts: AccountWithSpend[] = await Promise.all(
      accounts.map(async (a, i) => ({
        ...a,
        // Only accounts that ever spent can have a last spend; cap the extra calls.
        lastSpendAt: a.amountSpentCents > 0 && i < 20 ? await client.lastSpendAt(token, a.id).catch(() => null) : null,
      })),
    );
    adAccounts.sort(
      (a, b) =>
        (b.lastSpendAt?.getTime() ?? 0) - (a.lastSpendAt?.getTime() ?? 0) ||
        b.amountSpentCents - a.amountSpentCents ||
        a.name.localeCompare(b.name),
    );
    return { adAccounts, pages: pages as MetaPage[] };
  } catch (err) {
    if (err instanceof MetaError && err.expired) {
      throw new ApiError(401, "meta_reconnect", "Facebook needs you to connect again.");
    }
    req.log.error({ err }, "Facebook assets failed");
    throw new ApiError(502, "meta_error", "Facebook isn’t responding. Try again in a moment.");
  }
}

function missingFor(usable: MetaAdAccount[], pages: MetaPage[]): Missing[] {
  const missing: Missing[] = [];
  if (pages.length === 0) missing.push("page");
  if (usable.length === 0) missing.push("ad_account");
  else if (!usable.some((a) => a.hasPaymentMethod)) missing.push("payment_method");
  return missing;
}
