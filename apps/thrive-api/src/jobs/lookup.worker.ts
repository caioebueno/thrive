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
  socialProfile,
  type Candidate,
} from "../lib/channels.js";
import type { BusinessStore, Check, LookupRecord } from "../lib/businessStore.js";
import { costMicros, type PlaceSearcher, type SearchUsage } from "../lib/placeSearch.js";
import { normalizePresence, parsePhone } from "../lib/presence.js";
import type { PageFetcher } from "../lib/safeFetch.js";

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
}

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
  try {
    const existing = await store.listPlaces(business.id);
    const found: Candidate[] = [];
    const presence = normalizePresence(business.presence ?? "");
    const read = new Set<string>();
    let website: string | undefined;

    if (presence.type === "url") {
      await set("website", "running");
      website = presence.url;
      const own = await readOwnPages(deps.fetchPage, [presence.url], read, null, log);
      if (own.home) {
        website = own.home.url;
        found.push({ kind: "website", name: "Your website", label: own.home.label, url: own.home.url, confidence: "high", origin: "input" });
      }
      found.push(...own.places);
      await set("website", "done");
    } else if (presence.type === "phone") {
      found.push({ kind: "phone", name: "Phone", label: DEFAULT_LABEL.phone, phone: presence.e164, confidence: "high", origin: "input" });
    } else if (presence.type === "handle" && presence.url && presence.network) {
      // A profile link the owner typed is theirs; Instagram and the others can't be read, so it isn't fetched.
      found.push({ kind: "social_profile", name: presence.network, label: DEFAULT_LABEL.social_profile, url: presence.url, confidence: "high", origin: "input" });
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

      // Pass 2: their own pages that search found (a website, a link-in-bio page) are read for more links.
      const toRead = new Set(result.pages);
      for (const c of result.places) {
        if (c.url && (isLinkInBio(c.url) || (c.kind === "website" && !website))) toRead.add(c.url);
      }
      const more = await readOwnPages(deps.fetchPage, [...toRead].slice(0, MAX_FOUND_PAGES), read, business.name, log);
      found.push(...more.places);
      if (more.home && !website) {
        found.push({ kind: "website", name: "Your website", label: more.home.label, url: more.home.url, confidence: "high", origin: "search" });
      }

      const handle = presence.type === "handle" ? presence.handle.toLowerCase() : null;
      const listed = result.places.filter((c) => !(c.url && isLinkInBio(c.url)));
      found.push(...(await verify(deps.fetchPage, listed, business.name, handle)));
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
        return { ...c, url: page.url };
      } catch {
        return null;
      }
    }),
  );
  return checked.filter((c): c is Candidate => c !== null);
}

/** Most pages read in pass 2, and most order/contact pages read under each website. */
const MAX_FOUND_PAGES = 3;
const MAX_SUB_PAGES = 4;

interface OwnPages {
  /** The first website page that loaded, with what it says about selling. */
  home: { url: string; label: string } | null;
  places: Candidate[];
}

/**
 * Reads pages the business owns, without AI: each start page, then the order, booking and contact pages
 * it links to on the same site, and any link-in-bio page it links to.
 * `name` is set for pages search found: a page counts only when it names the business.
 */
async function readOwnPages(
  fetchPage: PageFetcher,
  start: string[],
  read: Set<string>,
  name: string | null,
  log?: LookupDeps["log"],
): Promise<OwnPages> {
  const out: OwnPages = { home: null, places: [] };
  const load = async (url: string) => {
    const key = url.replace(/\/$/, "").toLowerCase();
    if (read.has(key) || isClosedHost(url)) return null;
    read.add(key);
    try {
      const page = await fetchPage(url);
      return page.status < 400 ? page : null;
    } catch (err) {
      log?.warn({ err, url }, "lookup: page did not load");
      return null;
    }
  };
  const first = await Promise.all(start.map(load));
  const next: string[] = [];
  first.forEach((page, i) => {
    if (!page) return;
    if (name && !mentionsBusiness(page.html, name, page.url)) return;
    if (!out.home && !isLinkInBio(page.url)) out.home = { url: page.url, label: siteLabel(page.html) };
    const site = extractFromSite(page.html, page.url);
    out.places.push(...site.places);
    next.push(...site.pages.slice(0, MAX_SUB_PAGES), ...site.bios);
  });
  const second = await Promise.all([...new Set(next)].map(load));
  for (const page of second) {
    if (page) out.places.push(...extractFromSite(page.html, page.url).places);
  }
  return out;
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
