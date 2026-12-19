// Reads the owner's Meta history with their token: every ad account it reaches (not only the one they chose),
// every ad's results month by month back about 37 months, and the chosen ad account's pixels.
// Read only: it never creates, edits or turns on anything, and spends nothing.
import type { FastifyBaseLogger } from "fastify";
import type { BusinessStore } from "../lib/businessStore.js";
import { decrypt } from "../lib/crypto.js";
import type { FactInput } from "../lib/facts.js";
import type { GatherStore, PastAdRow } from "../lib/gather.js";
import { countResults, MetaError, toMinor, type MetaAdDetail, type MetaAdMonth, type MetaClient } from "../lib/meta.js";
import type { AuthStore } from "../lib/store.js";

export const META_READ_QUEUE = "meta-read";

export interface MetaReadJob {
  metaReadId: string;
}

export interface MetaReadQueue {
  enqueue(metaReadId: string): Promise<void>;
}

export interface MetaReadDeps {
  gather: GatherStore;
  auth: AuthStore;
  business: BusinessStore;
  meta: MetaClient | null;
  tokenKey: string;
  now?: () => Date;
  log?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
  /** Called once a read ends, done or failed, with what started it. Setup uses it to start the first plan run. */
  afterRead?: (businessId: string, trigger: string) => Promise<void>;
}

/** How far back insights go. Meta keeps 37 months; asking for more is an error. */
export const HISTORY_MONTHS = 37;
/** Months per insights request, so a big account's answer stays small enough for Meta to send. */
const WINDOW_MONTHS = 6;

/** Monthly windows from about 37 months ago to today, oldest first, as YYYY-MM-DD pairs. */
export function historyWindows(today: Date): { since: string; until: string }[] {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (HISTORY_MONTHS - 1), 1));
  const out: { since: string; until: string }[] = [];
  for (let from = start; from <= today; ) {
    const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + WINDOW_MONTHS, 1));
    const until = new Date(Math.min(next.getTime() - 86_400_000, today.getTime()));
    out.push({ since: day(from), until: day(until) });
    from = next;
  }
  return out;
}

/** Creates a Meta read for the business and queues it, unless one is already waiting or running. */
export async function startMetaRead(gather: GatherStore, queue: MetaReadQueue, businessId: string, trigger: string): Promise<string> {
  const latest = await gather.latestMetaRead(businessId);
  if (latest && (latest.status === "queued" || latest.status === "running")) return latest.id;
  const read = await gather.createMetaRead(businessId, trigger);
  await queue.enqueue(read.id);
  return read.id;
}

export async function runMetaRead(deps: MetaReadDeps, metaReadId: string): Promise<void> {
  const read = await deps.gather.getMetaRead(metaReadId);
  if (!read || (read.status !== "queued" && read.status !== "running")) return;
  await readMeta(deps, metaReadId);
  // A failed read still leads on: the agents plan with what we have.
  await deps.afterRead?.(read.businessId, read.trigger).catch((err) => deps.log?.warn({ err, metaReadId }, "after meta read failed"));
}

async function readMeta(deps: MetaReadDeps, metaReadId: string): Promise<void> {
  const { gather, log } = deps;
  const now = () => deps.now?.() ?? new Date();
  const read = await gather.getMetaRead(metaReadId);
  if (!read || (read.status !== "queued" && read.status !== "running")) return;
  await gather.updateMetaRead(read.id, { status: "running", startedAt: now() });
  const fail = (error: string) => gather.updateMetaRead(read.id, { status: "failed", error, finishedAt: now() });

  try {
    if (!deps.meta) return void (await fail("meta_not_configured"));
    const conn = await deps.auth.getConnection(read.userId);
    if (!conn) return void (await fail("not_connected"));
    const token = decrypt(conn.accessTokenEnc, deps.tokenKey);
    const meta = deps.meta;
    const run = { metaReadId: read.id };

    const accounts = await meta.adAccounts(token);
    const facts: FactInput[] = [];
    if (accounts.length) {
      facts.push({ key: "meta.ad_accounts", value: accounts.map((a) => `${a.name} (${a.currency})`), confidence: "high" });
    }
    if (conn.pageName) facts.push({ key: "meta.page", value: conn.pageName, confidence: "high" });
    const chosen = accounts.find((a) => a.id === conn.adAccountId);
    if (chosen) {
      const spent = new Intl.NumberFormat("en-US", { style: "currency", currency: chosen.currency }).format(
        chosen.amountSpentCents / (toMinor(1, chosen.currency)),
      );
      facts.push({ key: "meta.lifetime_spend", value: `${spent} on ${chosen.name}`, confidence: "high" });
      // Pixels and their events on the chosen account; a missing permission just leaves them out.
      try {
        const pixels = await meta.pixels(token, chosen.id);
        if (pixels.length) {
          facts.push({
            key: "tracking.pixel",
            value: pixels.map((p) => `${p.name} (${p.id}) · ${p.lastFiredAt ? `last fired ${p.lastFiredAt.toISOString().slice(0, 10)}` : "never fired"}`),
            confidence: "high",
          });
          const events = new Set<string>();
          for (const p of pixels.slice(0, 5)) for (const e of await meta.pixelEvents(token, p.id).catch(() => [] as string[])) events.add(e);
          if (events.size) facts.push({ key: "tracking.events", value: [...events].sort(), confidence: "high" });
        } else {
          facts.push({ key: "tracking.pixel", value: ["No pixel on this ad account"], confidence: "high" });
        }
      } catch (err) {
        if (!(err instanceof MetaError) || err.expired || err.rateLimited) throw err;
        log?.warn({ err, metaReadId }, "meta read: pixels not readable");
      }
    }
    await gather.saveFacts(read.businessId, "meta", run, facts);

    // Every ad account the token reaches, month by month. An account it can't read is skipped.
    const rows: PastAdRow[] = [];
    let stoppedBy: string | null = null;
    const windows = historyWindows(now());
    for (const account of accounts) {
      const months: MetaAdMonth[] = [];
      try {
        for (const w of windows) months.push(...(await meta.adMonths(token, account.id, w.since, w.until)));
      } catch (err) {
        if (err instanceof MetaError && err.rateLimited) {
          stoppedBy = "rate_limit";
          break;
        }
        if (err instanceof MetaError && err.noAccess) {
          log?.warn({ err, metaReadId, adAccountId: account.id }, "meta read: ad account not readable");
          continue;
        }
        throw err;
      }
      const spent = months.filter((m) => m.spend > 0 || m.impressions > 0);
      if (!spent.length) continue;
      const ids = [...new Set(spent.map((m) => m.adId))];
      let details = new Map<string, MetaAdDetail>();
      try {
        details = await meta.adDetails(token, ids);
      } catch (err) {
        if (err instanceof MetaError && err.rateLimited) stoppedBy = "rate_limit";
        else if (!(err instanceof MetaError) || err.expired) throw err;
      }
      for (const m of spent) {
        const d = details.get(m.adId);
        // Ads that ran as this business: as its Page. Without a Page to compare, only the chosen ad account counts.
        const asThisBusiness = conn.pageId && d?.pageId ? d.pageId === conn.pageId : account.id === conn.adAccountId;
        if (!asThisBusiness) continue;
        rows.push({
          adAccountId: account.id,
          adAccountName: account.name,
          currency: account.currency,
          campaignId: m.campaignId,
          campaignName: m.campaignName,
          adsetId: m.adsetId,
          adsetName: m.adsetName,
          adId: m.adId,
          adName: m.adName,
          objective: m.objective,
          status: d?.status ?? null,
          creativeTitle: d?.title?.slice(0, 300) ?? null,
          creativeBody: d?.body?.slice(0, 2000) ?? null,
          creativeLinkUrl: d?.linkUrl?.slice(0, 1000) ?? null,
          thumbnailUrl: d?.thumbnailUrl?.slice(0, 1000) ?? null,
          month: new Date(`${m.dateStart.slice(0, 7)}-01T00:00:00Z`),
          spendCents: toMinor(m.spend, account.currency),
          impressions: m.impressions,
          clicks: m.clicks,
          ...countResults(m.actions),
        });
      }
      if (stoppedBy) break;
    }
    // A read cut short by a rate limit keeps the rows from before, unless it found some itself.
    if (!stoppedBy || rows.length) await gather.replacePastAds(read.businessId, read.id, rows);

    const ads = new Set(rows.map((r) => r.adId)).size;
    await gather.updateMetaRead(read.id, {
      status: "done",
      adAccounts: accounts.length,
      ads,
      monthRows: rows.length,
      stoppedBy,
      error: null,
      finishedAt: now(),
    });
    log?.info({ metaReadId, adAccounts: accounts.length, ads, monthRows: rows.length, stoppedBy }, "meta read finished");
  } catch (err) {
    log?.error({ err, metaReadId }, "meta read failed");
    const code = err instanceof MetaError ? (err.expired ? "token_expired" : err.rateLimited ? "rate_limit" : "meta_error") : "unknown";
    await fail(`${code}: ${(err as Error).message}`.slice(0, 300));
  }
}

/** Runs Meta reads in this process, for tests and local runs without Redis. */
export function inlineMetaReadQueue(deps: MetaReadDeps): MetaReadQueue & { idle(): Promise<void>; ids: string[] } {
  const running = new Set<Promise<void>>();
  const ids: string[] = [];
  return {
    ids,
    async enqueue(id) {
      ids.push(id);
      const p = runMetaRead(deps, id).finally(() => running.delete(p));
      running.add(p);
    },
    async idle() {
      while (running.size) await Promise.all(running);
    },
  };
}
