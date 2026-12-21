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
  /** False when the person's role on the account can only look (no ADVERTISE or MANAGE task). */
  canAdvertise: boolean;
}

export interface MetaPage {
  id: string;
  name: string;
  followers: number | null;
  /** False when the person's role on the Page doesn't let them advertise for it. */
  canAdvertise: boolean;
}

/** Tasks that let someone run ads. Meta leaves the list out for some roles; then nothing is blocked. */
const AD_TASKS = ["ADVERTISE", "MANAGE"];
export function hasAdTask(tasks: string[] | undefined): boolean {
  return !tasks || tasks.some((t) => AD_TASKS.includes(t));
}

/** One ad's results for one calendar month, as Meta's insights report them. */
export interface MetaAdMonth {
  adId: string;
  adName: string;
  adsetId: string;
  adsetName: string;
  campaignId: string;
  campaignName: string;
  objective: string | null;
  /** YYYY-MM-DD, the first day of the month (or of the range, if it started mid-month). */
  dateStart: string;
  /** In the account currency's major unit, as Meta sends it. */
  spend: number;
  impressions: number;
  clicks: number;
  actions: { type: string; value: number }[];
}

/** What an ad showed, and which Page it ran as. */
export interface MetaAdDetail {
  status: string | null;
  /** The Page the ad ran as, when Meta says. */
  pageId: string | null;
  title: string | null;
  body: string | null;
  linkUrl: string | null;
  thumbnailUrl: string | null;
}

export interface MetaPixel {
  id: string;
  name: string;
  lastFiredAt: Date | null;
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
  /**
   * Ad-level results by calendar month between two days (YYYY-MM-DD), every page of them. Read only. Meta keeps
   * about 37 months of insights.
   */
  adMonths(token: string, adAccountId: string, since: string, until: string): Promise<MetaAdMonth[]>;
  /** Status, Page and creative text of these ads, by ad id. Read only. */
  adDetails(token: string, adIds: string[]): Promise<Map<string, MetaAdDetail>>;
  pixels(token: string, adAccountId: string): Promise<MetaPixel[]>;
  /** Names of the events a pixel received lately, e.g. PageView, Purchase. */
  pixelEvents(token: string, pixelId: string): Promise<string[]>;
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

  /** Meta asked us to slow down: app, user or ad account rate limits. */
  get rateLimited(): boolean {
    return this.code !== null && RATE_LIMIT_CODES.has(this.code);
  }

  /** The token can't see this object (another person's ad account, a missing permission). */
  get noAccess(): boolean {
    return this.code === 10 || this.code === 200 || this.code === 100 || this.status === 403;
  }
}

/** 4 app, 17 user, 32 page, 613 and 80000-80014 ad account rate limits. */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]);

/** Waits between retries of a rate-limited call, in ms. Tests set it to 0. */
export const META_RETRY_WAIT = { ms: 5_000 };

/** Currencies Meta counts without a minor unit: their amounts aren't multiplied by 100. */
const ZERO_DECIMAL = new Set(["JPY", "KRW", "CLP", "COP", "CRC", "HUF", "ISK", "IDR", "PYG", "TWD", "VND"]);

/** A Graph money amount in the major unit ("12.34") to the minor unit (1234), for that currency. */
export function toMinor(amount: number, currency: string): number {
  return Math.round(amount * (ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100));
}

const RESULT_TYPES = {
  sales: [["purchase", "omni_purchase", "offsite_conversion.fb_pixel_purchase", "onsite_web_purchase", "onsite_conversion.purchase"]],
  signUps: [
    ["lead", "offsite_conversion.fb_pixel_lead", "onsite_conversion.lead_grouped", "onsite_conversion.lead"],
    ["complete_registration", "offsite_conversion.fb_pixel_complete_registration", "omni_complete_registration"],
  ],
  calls: [["click_to_call_native_call_placed", "click_to_call_call_confirm", "onsite_conversion.click_to_call"]],
  messages: [["onsite_conversion.messaging_conversation_started_7d", "onsite_conversion.total_messaging_connection"]],
} as const;

/**
 * Results by kind from Meta's actions list. Meta reports the same result under several names (purchase,
 * omni_purchase, the pixel's), so each group counts its largest one; separate groups (leads, registrations) add up.
 */
export function countResults(actions: { type: string; value: number }[]): { sales: number; signUps: number; calls: number; messages: number } {
  const by = new Map(actions.map((a) => [a.type, a.value]));
  const sum = (groups: readonly (readonly string[])[]) =>
    Math.round(groups.reduce((t, g) => t + Math.max(0, ...g.map((k) => by.get(k) ?? 0)), 0));
  return { sales: sum(RESULT_TYPES.sales), signUps: sum(RESULT_TYPES.signUps), calls: sum(RESULT_TYPES.calls), messages: sum(RESULT_TYPES.messages) };
}

type Fetch = typeof fetch;

export function graphClient(opts: { appId: string; appSecret: string; version: string; fetch?: Fetch }): MetaClient {
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(path: string, params: Record<string, string>, method = "GET"): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await callOnce<T>(path, params, method);
      } catch (err) {
        // Reads that hit a rate limit wait and try again, twice; then the caller decides.
        if (method !== "GET" || attempt >= 2 || !(err instanceof MetaError) || !err.rateLimited) throw err;
        await new Promise((r) => setTimeout(r, META_RETRY_WAIT.ms * (attempt + 1)));
      }
    }
  }

  async function callOnce<T>(path: string, params: Record<string, string>, method: string): Promise<T> {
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
        user_tasks?: string[];
      }>("me/adaccounts", {
        fields: "id,name,currency,account_status,amount_spent,funding_source,funding_source_details,user_tasks",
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
        canAdvertise: hasAdTask(r.user_tasks),
      }));
    },

    async pages(token) {
      const rows = await all<{ id: string; name: string; followers_count?: number; tasks?: string[] }>("me/accounts", {
        fields: "id,name,followers_count,tasks",
        access_token: token,
      });
      return rows.map((r) => ({ id: r.id, name: r.name, followers: r.followers_count ?? null, canAdvertise: hasAdTask(r.tasks) }));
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

    async adMonths(token, adAccountId, since, until) {
      type Row = {
        ad_id: string; ad_name?: string; adset_id?: string; adset_name?: string; campaign_id?: string; campaign_name?: string;
        objective?: string; spend?: string; impressions?: string; clicks?: string; date_start: string;
        actions?: { action_type: string; value: string }[];
      };
      const out: MetaAdMonth[] = [];
      let after: string | undefined;
      // Up to 40 pages of 500 rows: 20,000 ad-months per window.
      for (let i = 0; i < 40; i++) {
        const page = await call<{ data: Row[]; paging?: { cursors?: { after?: string }; next?: string } }>(`${adAccountId}/insights`, {
          level: "ad",
          time_increment: "monthly",
          time_range: JSON.stringify({ since, until }),
          fields: "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,objective,spend,impressions,clicks,actions,date_start",
          limit: "500",
          access_token: token,
          ...(after ? { after } : {}),
        });
        for (const r of page.data) {
          out.push({
            adId: r.ad_id,
            adName: r.ad_name ?? r.ad_id,
            adsetId: r.adset_id ?? "",
            adsetName: r.adset_name ?? "",
            campaignId: r.campaign_id ?? "",
            campaignName: r.campaign_name ?? "",
            objective: r.objective ?? null,
            dateStart: r.date_start,
            spend: Number(r.spend ?? 0) || 0,
            impressions: Number(r.impressions ?? 0) || 0,
            clicks: Number(r.clicks ?? 0) || 0,
            actions: (r.actions ?? []).map((a) => ({ type: a.action_type, value: Number(a.value) || 0 })),
          });
        }
        after = page.paging?.next ? page.paging.cursors?.after : undefined;
        if (!after) break;
      }
      return out;
    },

    async adDetails(token, adIds) {
      type Creative = {
        title?: string; body?: string; link_url?: string; thumbnail_url?: string; effective_object_story_id?: string;
        object_story_spec?: { page_id?: string; link_data?: { link?: string; message?: string; name?: string }; video_data?: { message?: string; title?: string } };
      };
      const out = new Map<string, MetaAdDetail>();
      for (let i = 0; i < adIds.length; i += 50) {
        const ids = adIds.slice(i, i + 50);
        const res = await call<Record<string, { effective_status?: string; creative?: Creative }>>("", {
          ids: ids.join(","),
          fields: "effective_status,creative{title,body,link_url,thumbnail_url,effective_object_story_id,object_story_spec}",
          access_token: token,
        });
        for (const [id, ad] of Object.entries(res)) {
          const c = ad.creative ?? {};
          const spec = c.object_story_spec ?? {};
          out.set(id, {
            status: ad.effective_status ?? null,
            pageId: spec.page_id ?? c.effective_object_story_id?.split("_")[0] ?? null,
            title: c.title ?? spec.link_data?.name ?? spec.video_data?.title ?? null,
            body: c.body ?? spec.link_data?.message ?? spec.video_data?.message ?? null,
            linkUrl: c.link_url ?? spec.link_data?.link ?? null,
            thumbnailUrl: c.thumbnail_url ?? null,
          });
        }
      }
      return out;
    },

    async pixels(token, adAccountId) {
      const rows = await all<{ id: string; name?: string; last_fired_time?: string }>(`${adAccountId}/adspixels`, {
        fields: "id,name,last_fired_time",
        access_token: token,
      });
      return rows.map((r) => ({ id: r.id, name: r.name ?? r.id, lastFiredAt: r.last_fired_time ? new Date(r.last_fired_time) : null }));
    },

    async pixelEvents(token, pixelId) {
      const res = await call<{ data: { data?: { value?: string }[] }[] }>(`${pixelId}/stats`, { aggregation: "event", access_token: token });
      const names = new Set<string>();
      for (const bucket of res.data ?? []) for (const d of bucket.data ?? []) if (d.value) names.add(d.value);
      return [...names].sort();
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
