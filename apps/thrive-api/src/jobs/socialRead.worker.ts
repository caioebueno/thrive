// Reads every public social account of a business, in depth: the accounts the lookup found, plus accounts those
// profiles link to. Up to 24 months or 500 posts an account, within a credit cap per read. Public data only,
// through ScrapeCreators; nothing about people who comment is read or kept.
import type { FastifyBaseLogger } from "fastify";
import type { BusinessStore } from "../lib/businessStore.js";
import type { GatherStore, SocialAccountRow } from "../lib/gather.js";
import { ScrapeError, creditBudget, type SocialSource } from "../lib/scrapeCreators.js";
import {
  NETWORK_NAME,
  accountKey,
  captionsForSummary,
  socialAccountFromUrl,
  socialAssets,
  socialFacts,
  type SocialAccountRef,
  type SocialProfile,
} from "../lib/social.js";
import type { SocialThemes } from "../lib/socialThemes.js";

export const SOCIAL_READ_QUEUE = "social-read";

export interface SocialReadJob {
  socialReadId: string;
}

export interface SocialReadQueue {
  enqueue(socialReadId: string): Promise<void>;
}

export interface SocialReadLimits {
  /** Credits one read may use; about a dollar or two per 1,000. */
  creditCap: number;
  months: number;
  postsPerAccount: number;
  /** Most accounts read, found and linked together. */
  maxAccounts: number;
}

export const DEFAULT_SOCIAL_LIMITS: SocialReadLimits = { creditCap: 1500, months: 24, postsPerAccount: 500, maxAccounts: 12 };

export interface SocialReadDeps {
  gather: GatherStore;
  business: BusinessStore;
  /** null when SCRAPECREATORS_API_KEY isn't set: reads fail with not_configured. */
  source: SocialSource | null;
  /** Claude summarising what the posts are about. null: no themes fact. */
  themes?: SocialThemes | null;
  limits?: SocialReadLimits;
  now?: () => Date;
  log?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
}

/** Creates a social read for the business and queues it, unless one is already waiting or running. */
export async function startSocialRead(gather: GatherStore, queue: SocialReadQueue, businessId: string, trigger: string): Promise<string> {
  const latest = await gather.latestSocialRead(businessId);
  if (latest && (latest.status === "queued" || latest.status === "running")) return latest.id;
  const read = await gather.createSocialRead(businessId, trigger);
  await queue.enqueue(read.id);
  return read.id;
}

/**
 * The accounts to start from: social links among the business's places. When the owner confirmed some places,
 * only those; otherwise every place the lookup found.
 */
export function startingAccounts(places: { url: string | null; confirmed: boolean; checked: boolean }[]): SocialAccountRef[] {
  const chosen = places.some((p) => p.confirmed) ? places.filter((p) => p.confirmed) : places;
  const out = new Map<string, SocialAccountRef>();
  for (const p of chosen) {
    const ref = p.url ? socialAccountFromUrl(p.url) : null;
    if (ref && !out.has(accountKey(ref))) out.set(accountKey(ref), ref);
  }
  return [...out.values()];
}

const label = (r: SocialAccountRef) => `${r.network} ${r.network === "facebook" || r.network === "linkedin" ? r.handle : `@${r.handle.replace(/^@/, "")}`}`;

export async function runSocialRead(deps: SocialReadDeps, socialReadId: string): Promise<void> {
  const { gather, log } = deps;
  const limits = deps.limits ?? DEFAULT_SOCIAL_LIMITS;
  const now = () => deps.now?.() ?? new Date();
  const read = await gather.getSocialRead(socialReadId);
  if (!read || (read.status !== "queued" && read.status !== "running")) return;
  await gather.updateSocialRead(read.id, { status: "running", startedAt: now() });
  const budget = creditBudget(limits.creditCap);
  const fail = (error: string) => gather.updateSocialRead(read.id, { status: "failed", error, credits: budget.used(), finishedAt: now() });

  try {
    if (!deps.source) return void (await fail("scraper_not_configured"));
    const places = await deps.business.listPlaces(read.businessId);
    const queue: { ref: SocialAccountRef; from: string }[] = startingAccounts(places).map((ref) => ({ ref, from: "places" }));
    if (!queue.length) {
      await gather.replaceSocialAccounts(read.businessId, read.id, []);
      await gather.updateSocialRead(read.id, { status: "done", accounts: 0, posts: 0, credits: 0, stoppedBy: "no_accounts", error: null, finishedAt: now() });
      return;
    }

    const since = new Date(now().getTime() - limits.months * 30.5 * 86_400_000);
    const seen = new Set(queue.map((q) => accountKey(q.ref)));
    const profiles: SocialProfile[] = [];
    const rows: SocialAccountRow[] = [];
    let stoppedBy: string | null = null;

    for (let i = 0; i < queue.length; i++) {
      const { ref, from } = queue[i]!;
      const row = (status: string, p?: SocialProfile): SocialAccountRow => ({
        network: ref.network,
        handle: ref.handle,
        url: ref.url,
        name: p?.name?.slice(0, 200) ?? null,
        bio: p?.bio?.slice(0, 300) ?? null,
        followers: p?.followers ?? null,
        postsCount: p?.postsCount ?? null,
        postsRead: p?.posts.length ?? 0,
        foundFrom: from,
        status,
      });
      if (stoppedBy) {
        rows.push(row("skipped"));
        continue;
      }
      try {
        const res = await deps.source.read(ref, { since, maxPosts: limits.postsPerAccount, budget });
        if (!res) {
          rows.push(row("not_found"));
          continue;
        }
        if (res.capped) stoppedBy = "credit_cap";
        profiles.push(res.profile);
        rows.push(row("read", res.profile));
        // Their other accounts, from the links this profile shows.
        for (const link of res.profile.links) {
          const linked = socialAccountFromUrl(link);
          if (!linked || seen.has(accountKey(linked)) || queue.length >= limits.maxAccounts) continue;
          seen.add(accountKey(linked));
          queue.push({ ref: linked, from: `linked from ${label(ref)}` });
        }
      } catch (err) {
        if (err instanceof ScrapeError && err.fatal) throw err;
        log?.warn({ err, socialReadId, account: accountKey(ref) }, "social read: account failed");
        rows.push(row("failed"));
      }
    }

    const run = { socialReadId: read.id };
    const facts = socialFacts(profiles, now());
    if (deps.themes && profiles.some((p) => p.posts.some((x) => x.caption))) {
      try {
        const themes = await deps.themes.summarize({ posts: captionsForSummary(profiles) });
        if (themes.length) facts.push({ key: "social.themes", value: themes, confidence: "medium" });
      } catch (err) {
        log?.warn({ err, socialReadId }, "social read: themes failed");
      }
    }
    await gather.saveFacts(read.businessId, "social", run, facts);
    await gather.addAssets(read.businessId, "social", run, socialAssets(profiles));
    await gather.replaceSocialAccounts(read.businessId, read.id, rows);

    const posts = profiles.reduce((t, p) => t + p.posts.length, 0);
    await gather.updateSocialRead(read.id, {
      status: "done",
      accounts: profiles.length,
      posts,
      credits: budget.used(),
      stoppedBy,
      error: null,
      finishedAt: now(),
    });
    log?.info(
      { socialReadId, accounts: profiles.map((p) => `${NETWORK_NAME[p.network]}:${p.posts.length}`), posts, credits: budget.used(), stoppedBy },
      "social read finished",
    );
  } catch (err) {
    log?.error({ err, socialReadId }, "social read failed");
    const code = err instanceof ScrapeError ? (err.fatal ? "scraper_refused" : "scraper_error") : "unknown";
    await fail(`${code}: ${(err as Error).message}`.slice(0, 300));
  }
}

/** Runs social reads in this process, for tests and local runs without Redis. */
export function inlineSocialReadQueue(deps: SocialReadDeps): SocialReadQueue & { idle(): Promise<void>; ids: string[] } {
  const running = new Set<Promise<void>>();
  const ids: string[] = [];
  return {
    ids,
    async enqueue(id) {
      ids.push(id);
      const p = runSocialRead(deps, id).finally(() => running.delete(p));
      running.add(p);
    },
    async idle() {
      while (running.size) await Promise.all(running);
    },
  };
}
