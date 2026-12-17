// Thin client for the Meta Graph API. Routes use the MetaClient interface so tests can swap in a fake.

export function graphUrl(version: string, path: string): string {
  return `https://graph.facebook.com/${version}/${path.replace(/^\//, "")}`;
}

export function facebookLoginUrl(opts: {
  appId: string;
  configId: string;
  redirectUri: string;
  state: string;
  version: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.appId,
    config_id: opts.configId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    response_type: "code",
  });
  return `https://www.facebook.com/${opts.version}/dialog/oauth?${params.toString()}`;
}

export interface MetaToken {
  token: string;
  /** null when Meta doesn't say (some Login for Business tokens don't expire). */
  expiresAt: Date | null;
}

export interface MetaUser {
  id: string;
  /** The Facebook profile name, shown in Settings. */
  name: string | null;
  granted: string[];
  declined: string[];
}

export interface MetaAdAccount {
  /** Graph id, like act_123. */
  id: string;
  name: string;
  currency: string;
  /** 1 = active. Anything else means Meta won't run ads on it right now. */
  accountStatus: number;
  hasPaymentMethod: boolean;
  /** Card label Meta shows, like "Visa ending 4242", when it gives one. */
  paymentLabel: string | null;
  amountSpentCents: number;
}

export interface MetaPage {
  id: string;
  name: string;
  followers: number | null;
}

export interface MetaClient {
  /** Code from the OAuth callback → long-lived user token. */
  exchangeCode(code: string, redirectUri: string): Promise<MetaToken>;
  me(token: string): Promise<MetaUser>;
  adAccounts(token: string): Promise<MetaAdAccount[]>;
  pages(token: string): Promise<MetaPage[]>;
  /** Most recent day with spend in the last 90 days, or null. */
  lastSpendAt(token: string, adAccountId: string): Promise<Date | null>;
  /** The lowest daily budget the ad account accepts, in its currency's minor unit, or null if Meta doesn't say. */
  minDailyBudget(token: string, adAccountId: string): Promise<number | null>;
  /** Removes Thrive's access in Facebook. */
  revoke(token: string): Promise<void>;
  /**
   * Makes an empty campaign on the ad account, PAUSED, with no budget, ad sets or ads, so it can't spend.
   * Returns its id. Only called when SETUP_CREATE_PAUSED_CAMPAIGN is on.
   */
  createPausedCampaign(token: string, adAccountId: string, name: string): Promise<string>;
}

/** Setup's campaign: paused, and never given a budget here. */
export const PAUSED_CAMPAIGN = {
  objective: "OUTCOME_SALES",
  status: "PAUSED",
} as const;

/** A failed Graph call. `expired` is true when the token no longer works and the person must connect again. */
export class MetaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly expired: boolean,
  ) {
    super(message);
    this.name = "MetaError";
  }
}

type Fetch = typeof fetch;

export function graphClient(opts: { appId: string; appSecret: string; version: string; fetch?: Fetch }): MetaClient {
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(path: string, params: Record<string, string>, method = "GET"): Promise<T> {
    const url = `${graphUrl(opts.version, path)}?${new URLSearchParams(params)}`;
    let res: Response;
    try {
      res = await doFetch(url, { method, signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      throw new MetaError(`Graph ${path} unreachable: ${(err as Error).message}`, 0, null, false);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
    if (!res.ok || body.error) {
      const code = body.error?.code ?? null;
      // 190 = invalid or expired token, 102 = session expired.
      throw new MetaError(`Graph ${path}: ${body.error?.message ?? res.status}`, res.status, code, code === 190 || code === 102);
    }
    return body;
  }

  async function all<T>(path: string, params: Record<string, string>): Promise<T[]> {
    const out: T[] = [];
    let after: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await call<{ data: T[]; paging?: { cursors?: { after?: string }; next?: string } }>(path, {
        ...params,
        limit: "100",
        ...(after ? { after } : {}),
      });
      out.push(...page.data);
      after = page.paging?.next ? page.paging.cursors?.after : undefined;
      if (!after) break;
    }
    return out;
  }

  return {
    async exchangeCode(code, redirectUri) {
      const short = await call<{ access_token: string; expires_in?: number }>("oauth/access_token", {
        client_id: opts.appId,
        client_secret: opts.appSecret,
        redirect_uri: redirectUri,
        code,
      });
      try {
        const long = await call<{ access_token: string; expires_in?: number }>("oauth/access_token", {
          grant_type: "fb_exchange_token",
          client_id: opts.appId,
          client_secret: opts.appSecret,
          fb_exchange_token: short.access_token,
        });
        return { token: long.access_token, expiresAt: expiry(long.expires_in) };
      } catch {
        // Some Login for Business tokens can't be exchanged; they're already long-lived.
        return { token: short.access_token, expiresAt: expiry(short.expires_in) };
      }
    },

    async me(token) {
      const [user, perms] = await Promise.all([
        call<{ id: string; name?: string }>("me", { fields: "id,name", access_token: token }),
        call<{ data: { permission: string; status: string }[] }>("me/permissions", { access_token: token }),
      ]);
      return {
        id: user.id,
        name: user.name ?? null,
        granted: perms.data.filter((p) => p.status === "granted").map((p) => p.permission),
        declined: perms.data.filter((p) => p.status !== "granted").map((p) => p.permission),
      };
    },

    async adAccounts(token) {
      const rows = await all<{
        id: string;
        name?: string;
        currency?: string;
        account_status?: number;
        amount_spent?: string;
        funding_source?: string;
        funding_source_details?: { display_string?: string };
      }>("me/adaccounts", {
        fields: "id,name,currency,account_status,amount_spent,funding_source,funding_source_details",
        access_token: token,
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name || r.id.replace(/^act_/, "Ad account "),
        currency: r.currency ?? "USD",
        accountStatus: r.account_status ?? 0,
        hasPaymentMethod: Boolean(r.funding_source || r.funding_source_details?.display_string),
        paymentLabel: r.funding_source_details?.display_string ?? null,
        // amount_spent is in the account's minor unit already (cents for USD).
        amountSpentCents: Number(r.amount_spent ?? 0) || 0,
      }));
    },

    async pages(token) {
      const rows = await all<{ id: string; name: string; followers_count?: number }>("me/accounts", {
        fields: "id,name,followers_count",
        access_token: token,
      });
      return rows.map((r) => ({ id: r.id, name: r.name, followers: r.followers_count ?? null }));
    },

    async lastSpendAt(token, adAccountId) {
      const res = await call<{ data: { spend?: string; date_stop?: string }[] }>(`${adAccountId}/insights`, {
        fields: "spend",
        date_preset: "last_90d",
        time_increment: "1",
        limit: "100",
        access_token: token,
      });
      const days = res.data.filter((d) => Number(d.spend ?? 0) > 0 && d.date_stop).map((d) => d.date_stop!);
      const last = days.sort().at(-1);
      return last ? new Date(`${last}T00:00:00Z`) : null;
    },

    async minDailyBudget(token, adAccountId) {
      const res = await call<{ min_daily_budget?: number | string }>(adAccountId, {
        fields: "min_daily_budget",
        access_token: token,
      });
      const min = Number(res.min_daily_budget);
      return Number.isFinite(min) && min > 0 ? Math.round(min) : null;
    },

    async revoke(token) {
      await call("me/permissions", { access_token: token }, "DELETE");
    },

    async createPausedCampaign(token, adAccountId, name) {
      const res = await call<{ id: string }>(
        `${adAccountId}/campaigns`,
        {
          name,
          objective: PAUSED_CAMPAIGN.objective,
          status: PAUSED_CAMPAIGN.status,
          special_ad_categories: "[]",
          // Budgets would live on ad sets, and setup makes none.
          is_adset_budget_sharing_enabled: "false",
          access_token: token,
        },
        "POST",
      );
      return res.id;
    },
  };
}

function expiry(seconds: number | undefined): Date | null {
  return seconds && seconds > 0 ? new Date(Date.now() + seconds * 1000) : null;
}
