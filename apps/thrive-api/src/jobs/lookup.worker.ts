import type { FastifyBaseLogger } from "fastify";
import {
  DEFAULT_LABEL,
  dedupe,
  extractFromSite,
  lowerConfidence,
  mentionsBusiness,
  placeKey,
  siteLabel,
  type Candidate,
} from "../lib/channels.js";
import type { BusinessStore, Check, LookupRecord } from "../lib/businessStore.js";
import { costMicros, type PlaceSearcher, type SearchUsage } from "../lib/placeSearch.js";
import { normalizePresence, parsePhone } from "../lib/presence.js";
import type { PageFetcher } from "../lib/safeFetch.js";

// Finds where a business sells: reads its website without AI, then asks Claude with web search,
// then checks every link it got back before showing it.

export const LOOKUP_QUEUE = "lookup";

export interface LookupJob {
  lookupId: string;
}

/** Puts a lookup on the queue. server.ts uses BullMQ; tests run lookups in place. */
export interface LookupQueue {
  enqueue(lookupId: string): Promise<void>;
}

export interface LookupDeps {
  store: BusinessStore;
  fetchPage: PageFetcher;
  /** null when ANTHROPIC_API_KEY isn't set: only the website is read. */
  searcher: PlaceSearcher | null;
  log?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
}

const LINES = {
  website: "Reading your website",
  delivery: "Checking delivery apps",
  marketplaces: "Checking marketplaces and booking sites",
  messaging: "Checking phone and messaging",
} as const;

export function initialChecks(hasWebsite: boolean): Check[] {
  const keys = (hasWebsite ? ["website"] : []).concat(["delivery", "marketplaces", "messaging"]) as (keyof typeof LINES)[];
  return keys.map((key) => ({ key, label: LINES[key], state: "pending" }));
}

/** Searches done before each search line is marked done. */
const SEARCHES_PER_LINE = 2;

export async function runLookup(deps: LookupDeps, lookupId: string): Promise<void> {
  const { store, log } = deps;
  const lookup = await store.getLookup(lookupId);
  if (!lookup || (lookup.status !== "queued" && lookup.status !== "running")) return;
  const business = await store.getBusiness(lookup.userId);
  if (!business) return;

  const checks = lookup.checks.length ? lookup.checks.map((c) => ({ ...c })) : initialChecks(false);
  const set = async (key: string, state: Check["state"]) => {
    const c = checks.find((x) => x.key === key);
    if (!c || c.state === state) return;
    c.state = state;
    await store.updateLookup(lookupId, { checks });
  };
  await store.updateLookup(lookupId, { status: "running", startedAt: new Date(), checks });

  let usage: SearchUsage | null = null;
  let error: string | null = null;
  try {
    const existing = await store.listPlaces(business.id);
    const found: Candidate[] = [];
    const socials: string[] = [];
    const presence = normalizePresence(business.presence ?? "");
    let website: string | undefined;

    if (presence.type === "url") {
      await set("website", "running");
      try {
        const page = await deps.fetchPage(presence.url);
        if (page.status < 400) {
          website = page.url;
          found.push({
            kind: "website",
            name: "Your website",
            label: siteLabel(page.html),
            url: page.url,
            confidence: "high",
            origin: "input",
          });
          const site = extractFromSite(page.html, page.url);
          found.push(...site.places);
          socials.push(...site.socials);
        } else {
          website = presence.url;
        }
      } catch (err) {
        website = presence.url;
        log?.warn({ err, lookupId }, "lookup: website did not load");
      }
      await set("website", "done");
    } else if (presence.type === "phone") {
      found.push({ kind: "phone", name: "Phone", label: DEFAULT_LABEL.phone, phone: presence.e164, confidence: "high", origin: "input" });
    }

    const existingKeys = new Set(
      existing.map((p) => placeKey({ kind: p.kind, url: p.url ?? undefined, phone: p.phone ?? undefined })),
    );
    const searchLines = checks.filter((c) => c.key !== "website").map((c) => c.key);
    if (deps.searcher) {
      await set(searchLines[0]!, "running");
      let searches = 0;
      const result = await deps.searcher.search(
        {
          name: business.name,
          presence: presenceText(presence),
          website,
          known: [
            ...existing.map((p) => ({ kind: p.kind, name: p.name, url: p.url ?? undefined, phone: p.phone ?? undefined })),
            ...dedupe(found).filter((c) => !existingKeys.has(placeKey(c))),
          ],
          socials,
          hint: lookup.hint ?? undefined,
        },
        {
          onSearch: async () => {
            searches++;
            const done = Math.min(Math.floor(searches / SEARCHES_PER_LINE), searchLines.length - 1);
            for (let i = 0; i < done; i++) await set(searchLines[i]!, "done");
            await set(searchLines[done]!, "running");
          },
        },
      );
      usage = result.usage;
      found.push(...(await verify(deps.fetchPage, result.places, business.name)));
    } else {
      error = "search_not_configured";
    }
    for (const key of searchLines) await set(key, "done");

    const fresh = dedupe(found).filter((c) => !existingKeys.has(placeKey(c)));
    await store.addPlaces(business.id, lookupId, fresh);
    const total = existing.length + fresh.length;

    const cost = usage ? costMicros(usage) : 0;
    await store.updateLookup(lookupId, {
      status: total > 0 ? "done" : "empty",
      checks,
      usage,
      costMicros: cost,
      error,
      finishedAt: new Date(),
    });
    log?.info(
      { lookupId, attempt: lookup.attempt, found: fresh.length, total, usage, cost_usd: cost / 1e6 },
      "lookup finished",
    );
  } catch (err) {
    log?.error({ err, lookupId }, "lookup failed");
    await store.updateLookup(lookupId, {
      status: "failed",
      usage,
      costMicros: usage ? costMicros(usage) : undefined,
      error: err instanceof Error ? err.message.slice(0, 500) : "unknown",
      finishedAt: new Date(),
    });
  }
}

function presenceText(p: ReturnType<typeof normalizePresence>): string {
  switch (p.type) {
    case "url":
      return p.url;
    case "phone":
      return `phone ${p.e164}`;
    case "handle":
      return `@${p.handle} (an Instagram or TikTok handle)`;
    case "text":
      return p.text;
  }
}

/**
 * Checks what search returned: links must load and phones must be real numbers.
 * A page that loads but doesn't mention the business becomes "Not sure".
 * Sites that block bots (403, 429) keep their place but are never "high".
 */
export async function verify(fetchPage: PageFetcher, places: Candidate[], businessName: string): Promise<Candidate[]> {
  const checked = await Promise.all(
    places.map(async (c): Promise<Candidate | null> => {
      if (c.phone) {
        const p = parsePhone(c.phone);
        if (!p) return null;
        c = { ...c, phone: p.e164 };
        if (!c.url) return c;
      }
      if (!c.url) return null;
      try {
        const page = await fetchPage(c.url);
        if (page.status === 404 || page.status === 410 || page.status >= 500) return null;
        if (page.status >= 400) return { ...c, confidence: lowerConfidence(c.confidence, "medium") };
        if (!mentionsBusiness(page.html, businessName, page.url)) return { ...c, url: page.url, confidence: "low" };
        return { ...c, url: page.url };
      } catch {
        return null;
      }
    }),
  );
  return checked.filter((c): c is Candidate => c !== null);
}

/** Runs lookups in this process, for tests and local runs without Redis. */
export function inlineQueue(deps: LookupDeps): LookupQueue & { idle(): Promise<void> } {
  const running = new Set<Promise<void>>();
  return {
    async enqueue(lookupId) {
      const p = runLookup(deps, lookupId).finally(() => running.delete(p));
      running.add(p);
    },
    async idle() {
      while (running.size) await Promise.all(running);
    },
  };
}

export type { LookupRecord };
