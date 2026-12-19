import type { FastifyBaseLogger } from "fastify";
import {
  DEFAULT_LABEL,
  dedupe,
  extractFromSite,
  isClosedHost,
  isLinkInBio,
  lowerConfidence,
  mentionsBusiness,
  placeKey,
  siteLabel,
  socialCandidate,
  socialProfile,
  type Candidate,
} from "../lib/channels.js";
import type { BusinessStore, Check, LookupRecord } from "../lib/businessStore.js";
import { addUsage, costMicros, type PlaceSearcher, type SearchUsage } from "../lib/placeSearch.js";
import { normalizePresence, parsePhone } from "../lib/presence.js";
import type { FetchedPage, PageFetcher } from "../lib/safeFetch.js";
import type { GatherStore } from "../lib/gather.js";
import { crawlFacts, estimateReadMicros, type FactReader } from "../lib/factReader.js";
import type { FactInput } from "../lib/facts.js";
import { absorbPage, clueKey, DEFAULT_LIMITS, newCrawl, readLinks, searchClues, seed, type Clue, type CrawlLimits } from "../lib/crawl.js";

// Finds where a business sells, in two passes:
// 1. reads the pages the owner gave us without AI (website, its order and contact pages, link-in-bio),
//    then asks Claude with web search for every other presence and sales channel;
// 2. reads the website and link-in-bio pages that search found, for the links they show.
// Every link from search is checked before it is shown, except on networks that block logged-out visitors.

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
  /** Crawl limits; DEFAULT_LIMITS when not set. */
  limits?: CrawlLimits;
  /** Where facts and assets go. Not set: the lookup only finds places. */
  gather?: GatherStore;
  /** Claude reading their own pages for facts. null: only facts the crawl proves by itself. */
  reader?: FactReader | null;
  /** Called once a lookup has saved its places and facts, e.g. to read the social accounts it found. */
  afterLookup?: (businessId: string) => Promise<void>;
}

/** Time the facts step may take after the places are shown. */
const FACTS_TIME_MS = 60_000;

/**
 * Searches in each follow-up round, and its likely cost as a share of the first round's. Follow-up rounds
 * read as many result pages as the first one in real runs, so it's counted as a full round.
 */
const FOLLOW_UP_SEARCHES = 4;
const FOLLOW_UP_SHARE = 1;

const LINES = {
  website: "Reading your website",
  delivery: "Checking delivery apps",
  marketplaces: "Checking marketplaces and booking sites",
  messaging: "Checking social, phone and messaging",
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
  const limits = deps.limits ?? DEFAULT_LIMITS;
  const deadline = Date.now() + limits.timeLimitMs;
  const state = newCrawl(business.name);
  const graph = () => ({ steps: state.steps, pages_read: state.pagesRead, stopped_by: state.stoppedBy });
  try {
    const existing = await store.listPlaces(business.id);
    const presence = normalizePresence(business.presence ?? "");

    // What the owner typed starts the crawl, and counts as theirs.
    if (presence.type === "url") {
      await set("website", "running");
      seed(state, "url", presence.url);
    } else if (presence.type === "phone") {
      seed(state, "phone", presence.e164);
      state.places.push({ kind: "phone", name: "Phone", label: DEFAULT_LABEL.phone, phone: presence.e164, confidence: "high", origin: "input" });
    } else if (presence.type === "handle" && presence.url) {
      seed(state, "url", presence.url);
    } else if (presence.type === "handle") {
      seed(state, "handle", presence.handle);
    }
    // The business confirmed on "Find your business": its website is read, and its profiles count as theirs.
    if (business.website && presence.type !== "url") {
      await set("website", "running");
      seed(state, "url", business.website);
    }
    for (const url of [business.socials?.instagram, business.socials?.facebook]) {
      const profile = url ? socialCandidate(url, "input", "high") : null;
      if (profile) state.places.push(profile);
    }
    // The first search round gets the typed value itself, so it isn't searched again as a clue.
    state.frontier.take(["handle", "phone"], 2);

    await readLinks(state, deps.fetchPage, limits, deadline, log);
    await set("website", "done");

    const existingKeys = new Set(
      existing.map((p) => placeKey({ kind: p.kind, url: p.url ?? undefined, phone: p.phone ?? undefined })),
    );
    const searchLines = checks.filter((c) => c.key !== "website").map((c) => c.key);
    if (deps.searcher) {
      await set(searchLines[0]!, "running");
      let searches = 0;
      let lastCost = 0;
      const handle = presence.type === "handle" ? presence.handle.toLowerCase() : null;
      for (let round = 0; round < limits.maxSearchRounds; round++) {
        let follow: string[] | undefined;
        if (round > 0) {
          // Follow-up rounds search for the clues that can't be read: handles, phones, emails, other names.
          if (!state.frontier.pending(["handle", "phone", "email", "name", "address"])) break;
          const spent = usage ? costMicros(usage) : 0;
          if (spent + lastCost * FOLLOW_UP_SHARE > limits.costCapMicros) {
            state.stoppedBy ??= "cost";
            break;
          }
          follow = searchClues(state, business.name).lines;
        }
        if (deadline - Date.now() < 15_000) {
          state.stoppedBy ??= "time";
          break;
        }
        const result = await deps.searcher.search(
          {
            name: business.name,
            presence: presenceText(presence),
            website: state.places.find((p) => p.kind === "website")?.url ?? business.website ?? undefined,
            known: [
              ...existing.map((p) => ({ kind: p.kind, name: p.name, url: p.url ?? undefined, phone: p.phone ?? undefined })),
              ...dedupe(state.places).filter((c) => !existingKeys.has(placeKey(c))),
            ],
            hint: lookup.hint ?? undefined,
            follow,
            maxSearches: round === 0 ? undefined : FOLLOW_UP_SEARCHES,
            deadline,
          },
          round === 0
            ? {
                onSearch: async () => {
                  searches++;
                  const done = Math.min(Math.floor(searches / SEARCHES_PER_LINE), searchLines.length - 1);
                  for (let i = 0; i < done; i++) await set(searchLines[i]!, "done");
                  await set(searchLines[done]!, "running");
                },
              }
            : {},
        );
        usage = addUsage(usage, result.usage);
        lastCost = costMicros(result.usage);

        // What search found: their pages and new clues go on the queue; places are checked, and the pages
        // that load and match the business give more clues.
        const from: Clue = { type: "name", value: `search ${round + 1}`, from: null, owned: false, depth: 0 };
        const step = { clue: clueKey(from), from: null, did: "search" as const, found: [] as string[] };
        state.steps.push(step);
        for (const page of result.pages) state.frontier.add("url", page, from, false);
        for (const c of result.clues) state.frontier.add(c.type, c.value, from, false);
        const listed: Candidate[] = [];
        for (const c of result.places) {
          if (c.url && isLinkInBio(c.url)) state.frontier.add("url", c.url, from, false);
          else listed.push(c);
        }
        const checked = await verify(deps.fetchPage, listed, business.name, handle, (_c, page) => {
          const clue = state.frontier.visit("url", page.url, from, false);
          if (!clue) return;
          const s = { clue: clueKey(clue), from: clue.from, did: "read" as const };
          state.steps.push(s);
          absorbPage(state, clue, s, page, false);
        });
        state.places.push(...checked);
        step.found.push(...checked.map((c) => c.name));
        await readLinks(state, deps.fetchPage, limits, deadline, log);
      }
      if (!state.stoppedBy && state.frontier.pending(["handle", "phone", "email", "name", "address"])) state.stoppedBy = "search_rounds";
    } else {
      error = "search_not_configured";
    }
    for (const key of searchLines) await set(key, "done");

    const fresh = dedupe(state.places).filter((c) => !existingKeys.has(placeKey(c)));
    await store.addPlaces(business.id, lookupId, fresh);
    const total = existing.length + fresh.length;

    const cost = usage ? costMicros(usage) : 0;
    await store.updateLookup(lookupId, {
      status: total > 0 ? "done" : "empty",
      checks,
      usage,
      costMicros: cost,
      crawl: graph(),
      error,
      finishedAt: new Date(),
    });
    log?.info(
      { lookupId, attempt: lookup.attempt, found: fresh.length, total, usage, cost_usd: cost / 1e6, pages: state.pagesRead, stopped_by: state.stoppedBy },
      "lookup finished",
    );

    // Facts and assets, after the owner already sees their places. Within the same cost cap.
    if (deps.gather) {
      const step = await gatherFacts(deps, state, business, lookupId, usage, limits.costCapMicros);
      usage = step.usage;
      await store.updateLookup(lookupId, {
        usage,
        costMicros: usage ? costMicros(usage) : 0,
        crawl: { ...graph(), facts: step.facts, assets: step.assets, facts_skipped: step.skipped },
      });
    }
    if (deps.afterLookup && total > 0) {
      await deps.afterLookup(business.id).catch((err) => log?.warn({ err, lookupId }, "lookup: follow-up didn’t start"));
    }
  } catch (err) {
    log?.error({ err, lookupId }, "lookup failed");
    await store.updateLookup(lookupId, {
      status: "failed",
      usage,
      costMicros: usage ? costMicros(usage) : undefined,
      crawl: graph(),
      error: err instanceof Error ? err.message.slice(0, 500) : "unknown",
      finishedAt: new Date(),
    });
  }
}

/**
 * Saves what the crawl learned: facts it proved itself, facts Claude reads from their own pages (if it fits in
 * what's left of the cost cap), and the photos, videos and logos seen there. Never fails the lookup.
 */
export async function gatherFacts(
  deps: LookupDeps,
  state: ReturnType<typeof newCrawl>,
  business: { id: string; name: string },
  lookupId: string,
  usage: SearchUsage | null,
  capMicros: number,
): Promise<{ usage: SearchUsage | null; facts: number; assets: number; skipped: string | null }> {
  let skipped: string | null = null;
  let facts = 0;
  let assets = 0;
  try {
    const found = new Map<string, FactInput>(crawlFacts(state).map((f) => [f.key, f]));
    if (!deps.reader) skipped = "no_reader";
    else if (!state.ownPages.length) skipped = "no_own_pages";
    else {
      const input = { name: business.name, pages: state.ownPages };
      const spent = usage ? costMicros(usage) : 0;
      if (spent + estimateReadMicros(input) > capMicros) skipped = "cost";
      else {
        const read = await deps.reader.read(input, { timeoutMs: FACTS_TIME_MS });
        usage = addUsage(usage, read.usage);
        for (const f of read.facts) {
          const had = found.get(f.key);
          // Lists the crawl proved keep their items, plus Claude's; single values: Claude's, which come with a quote.
          if (had && Array.isArray(had.value) && Array.isArray(f.value)) {
            found.set(f.key, { ...f, value: [...new Set([...had.value, ...f.value])].slice(0, 12), confidence: "high" });
          } else found.set(f.key, f);
        }
      }
    }
    facts = await deps.gather!.saveFacts(business.id, "crawl", { lookupId }, [...found.values()]);
    assets = await deps.gather!.addAssets(business.id, "crawl", { lookupId }, state.assets);
  } catch (err) {
    deps.log?.warn({ err, lookupId }, "lookup: facts step failed");
    skipped = "error";
  }
  return { usage, facts, assets, skipped };
}

function presenceText(p: ReturnType<typeof normalizePresence>): string {
  switch (p.type) {
    case "url":
      return p.url;
    case "phone":
      return `phone ${p.e164}`;
    case "handle":
      return p.network ? `${p.network} profile ${p.url} (@${p.handle})` : `@${p.handle} (a handle; find which network it is on)`;
    case "text":
      return p.text;
  }
}

/**
 * Checks what search returned: links must load and phones must be real numbers.
 * A page that loads but doesn't mention the business becomes "Not sure".
 * Sites that block bots (403, 429) keep their place but are never "high".
 */
export async function verify(
  fetchPage: PageFetcher,
  places: Candidate[],
  businessName: string,
  /** The @handle the owner typed: a profile with it is theirs. */
  handle: string | null = null,
  /** Called with each page that loads and names the business, to take more clues from it. */
  onPage?: (c: Candidate, page: FetchedPage) => void,
): Promise<Candidate[]> {
  const checked = await Promise.all(
    places.map(async (c): Promise<Candidate | null> => {
      if (c.url) {
        const social = socialProfile(c.url);
        if (social) {
          // Instagram, Facebook and TikTok show nothing to logged-out visitors: trust search, or the owner's handle.
          const mine = handle !== null && social.handle === handle;
          return { ...c, kind: "social_profile", name: social.name, url: social.url, confidence: mine ? "high" : c.confidence };
        }
        if (isClosedHost(c.url)) return c;
      }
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
        onPage?.(c, page);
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
