import type { FastifyBaseLogger } from "fastify";
import type { BusinessStore, IdentifyCandidate } from "../lib/businessStore.js";
import { mentionsBusiness } from "../lib/channels.js";
import { logoFromPage, matchesOwnerLinks, ownerLinks, scoreCandidate, type BusinessIdentifier, type FacebookPictureFinder, type ReportedBusiness } from "../lib/identify.js";
import { costMicros } from "../lib/placeSearch.js";
import type { PageFetcher } from "../lib/safeFetch.js";

// Runs one "Find your business" search: Claude finds the matches, then code checks each website,
// takes the logo from it (or from the Facebook Page when the site has none), and decides how sure we are.
// Low matches are dropped.

export const IDENTIFY_QUEUE = "identify";

export interface IdentifyJob {
  identifyId: string;
}

export interface IdentifyQueue {
  enqueue(identifyId: string): Promise<void>;
}

export interface IdentifyDeps {
  store: BusinessStore;
  fetchPage: PageFetcher;
  /** null when ANTHROPIC_API_KEY isn't set: every search ends as failed. */
  identifier: BusinessIdentifier | null;
  /** The Facebook profile picture, used as the logo when the website shows none. */
  facebookPicture?: FacebookPictureFinder;
  log?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
}

export async function runIdentify(deps: IdentifyDeps, identifyId: string): Promise<void> {
  const { store, log } = deps;
  const row = await store.getIdentify(identifyId);
  if (!row || (row.status !== "queued" && row.status !== "running")) return;
  await store.updateIdentify(identifyId, { status: "running", startedAt: new Date() });
  let usage: unknown = null;
  try {
    if (!deps.identifier) throw new Error("search_not_configured");
    // Matches the owner turned down earlier aren't offered again.
    const exclude: { name: string; website: string | null; city: string | null }[] = [];
    for (const prev of await store.recentIdentifies(row.userId, 5)) {
      if (prev.id !== row.id && prev.rejectedAt) for (const c of prev.candidates) exclude.push({ name: c.name, website: c.website, city: c.city });
    }

    const result = await deps.identifier.identify({ name: row.name, description: row.description, city: row.city, foundAt: row.foundAt, exclude });
    const links = ownerLinks(row.foundAt);
    usage = result.usage;
    const checked = await Promise.all(
      result.businesses.map(async (b) => {
        const c = await checkWebsite(deps.fetchPage, b);
        if (!c.logoUrl && c.facebook && deps.facebookPicture) c.logoUrl = await deps.facebookPicture(c.facebook).catch(() => null);
        return c;
      }),
    );
    const candidates: IdentifyCandidate[] = [];
    for (const b of checked) {
      // A website or profile the owner named counts as one more source that backs the match up.
      if (matchesOwnerLinks(b, links)) b.evidence.push({ source: "owner", url: null, matched: ["website"] });
      const confidence = scoreCandidate({ name: row.name, city: row.city }, b);
      if (confidence === "low") continue;
      if (exclude.some((e) => e.name === b.name && e.website === b.website && e.city === b.city)) continue;
      candidates.push({
        id: `c${candidates.length + 1}`,
        name: b.name,
        category: b.category,
        city: b.city ?? row.city,
        website: b.website,
        instagram: b.instagram,
        facebook: b.facebook,
        phone: b.phone,
        maps_url: b.maps_url,
        logo_url: b.logoUrl,
        confidence,
        evidence: b.evidence.map((e) => ({ source: e.source, matched: e.matched })),
      });
    }
    // Best first: a sure match before a likely one.
    candidates.sort((a, b) => (a.confidence === b.confidence ? 0 : a.confidence === "high" ? -1 : 1));
    await store.updateIdentify(identifyId, {
      status: candidates.length ? "done" : "empty",
      candidates,
      usage,
      costMicros: costMicros(result.usage),
      finishedAt: new Date(),
    });
    log?.info({ identifyId, attempt: row.attempt, reported: result.businesses.length, shown: candidates.length, usage }, "identify finished");
  } catch (err) {
    log?.error({ err, identifyId }, "identify failed");
    await store.updateIdentify(identifyId, {
      status: "failed",
      usage,
      error: err instanceof Error ? err.message.slice(0, 500) : "unknown",
      finishedAt: new Date(),
    });
  }
}

/**
 * Loads the match's website. A site that is gone is dropped; one that loads and names the business
 * counts as a source and gives the logo. Sites that turn bots away (403) are kept, unchecked.
 */
async function checkWebsite(
  fetchPage: PageFetcher,
  b: ReportedBusiness,
): Promise<ReportedBusiness & { websiteChecked: boolean; logoUrl: string | null }> {
  if (!b.website) return { ...b, websiteChecked: false, logoUrl: null };
  try {
    const page = await fetchPage(b.website);
    if (page.status === 404 || page.status === 410 || page.status >= 500) return { ...b, website: null, websiteChecked: false, logoUrl: null };
    if (page.status >= 400) return { ...b, websiteChecked: false, logoUrl: null };
    if (!mentionsBusiness(page.html, b.name, page.url)) return { ...b, website: null, websiteChecked: false, logoUrl: null };
    return { ...b, website: page.url, websiteChecked: true, logoUrl: logoFromPage(page.html, page.url) };
  } catch {
    return { ...b, website: null, websiteChecked: false, logoUrl: null };
  }
}

/** Runs searches in this process, for tests and local runs without Redis. */
export function inlineIdentifyQueue(deps: IdentifyDeps): IdentifyQueue & { idle(): Promise<void> } {
  const running = new Set<Promise<void>>();
  return {
    async enqueue(identifyId) {
      const p = runIdentify(deps, identifyId).finally(() => running.delete(p));
      running.add(p);
    },
    async idle() {
      while (running.size) await Promise.all(running);
    },
  };
}
