import {
  DEFAULT_LABEL,
  extractFromSite,
  isClosedHost,
  isLinkInBio,
  lowerConfidence,
  mentionsBusiness,
  platformFor,
  siteLabel,
  socialCandidate,
  socialProfile,
  type Candidate,
  type Confidence,
} from "./channels.js";
import { bareHost, parsePhone } from "./presence.js";
import type { FetchedPage, PageFetcher } from "./safeFetch.js";
import type { AssetInput } from "./gather.js";

// The lookup as a crawler: every clue found (a link, a handle, a phone, an email, another name for the business)
// goes on a queue. Links are read; the rest become targeted web searches. Whatever they turn up adds new clues,
// until nothing new is left or a limit is reached.

export type ClueType = "url" | "handle" | "phone" | "email" | "name" | "address";

export interface Clue {
  type: ClueType;
  /** Normalised: a clean URL, a lowercase handle, an E.164 phone, a lowercase email, a name or an address. */
  value: string;
  /** The clue this one was found in; null for what the owner typed. */
  from: string | null;
  /** Found on a page the business owns, or typed by the owner. */
  owned: boolean;
  depth: number;
}

export function clueKey(c: Pick<Clue, "type" | "value">): string {
  return `${c.type}:${c.value}`;
}

/** Tidies a clue so the same thing found twice is seen once. Returns null for clues that aren't usable. */
export function normalizeClue(type: ClueType, raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  switch (type) {
    case "url": {
      try {
        const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
        if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
        const social = socialProfile(u.toString());
        if (social) return social.url.toLowerCase();
        u.hash = "";
        for (const p of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|hl$|igsh)/i.test(p)) u.searchParams.delete(p);
        u.hostname = u.hostname.toLowerCase();
        const s = u.toString();
        return u.pathname === "/" ? s : s.replace(/\/$/, "");
      } catch {
        return null;
      }
    }
    case "handle": {
      const h = v.replace(/^@/, "").toLowerCase();
      return /^[\w.]{2,30}$/.test(h) ? h : null;
    }
    case "phone":
      return parsePhone(v)?.e164 ?? null;
    case "email": {
      const e = v.replace(/^mailto:/i, "").split("?")[0]!.toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) && !/\.(png|jpe?g|gif|webp|svg)$/.test(e) && !/(example|sentry|wixpress|domain)\./.test(e)
        ? e
        : null;
    }
    case "name":
    case "address": {
      const t = v.replace(/\s+/g, " ");
      return t.length >= 3 && t.length <= 120 ? t : null;
    }
  }
}

/** The queue of clues to follow: each one once, the business's own clues first, then by how far they are from the start. */
export class Frontier {
  private queue: Clue[] = [];
  private seen = new Set<string>();

  /** Adds a clue unless it was seen before. Returns the clue as added, or null. */
  add(type: ClueType, raw: string, from: Clue | null, owned: boolean): Clue | null {
    const value = normalizeClue(type, raw);
    if (!value) return null;
    const clue: Clue = { type, value, from: from ? clueKey(from) : null, owned, depth: from ? from.depth + 1 : 0 };
    const key = clueKey(clue);
    if (this.seen.has(key)) return null;
    this.seen.add(key);
    this.queue.push(clue);
    return clue;
  }

  /** Marks a clue seen without queueing it, for a page already loaded elsewhere. */
  visit(type: ClueType, raw: string, from: Clue | null, owned: boolean): Clue | null {
    const c = this.add(type, raw, from, owned);
    if (c) this.queue = this.queue.filter((q) => q !== c);
    return c;
  }

  has(type: ClueType, raw: string): boolean {
    const value = normalizeClue(type, raw);
    return value !== null && this.seen.has(`${type}:${value}`);
  }

  /** Takes up to `n` clues of the given types: owned first, then the shallowest. */
  take(types: ClueType[], n: number, maxDepth = Infinity): Clue[] {
    const pick = this.queue
      .filter((c) => types.includes(c.type) && c.depth <= maxDepth)
      .sort((a, b) => Number(b.owned) - Number(a.owned) || a.depth - b.depth)
      .slice(0, n);
    this.queue = this.queue.filter((c) => !pick.includes(c));
    return pick;
  }

  pending(types: ClueType[]): number {
    return this.queue.filter((c) => types.includes(c.type)).length;
  }
}

/** What we know for sure about the business, from what the owner typed and their own pages. */
export interface Facts {
  names: Set<string>;
  /** Phone numbers as bare digits, national part, so "(973) 555-0142" and "+1 973 555 0142" match. */
  phones: Set<string>;
  domains: Set<string>;
  handles: Set<string>;
  cities: Set<string>;
  /** Emails on their own pages or typed by the owner. */
  emails: Set<string>;
}

export function newFacts(name: string): Facts {
  return { names: new Set([name]), phones: new Set(), domains: new Set(), handles: new Set(), cities: new Set(), emails: new Set() };
}

function phoneDigits(e164: string): string {
  return e164.replace(/\D/g, "").slice(-10);
}

/**
 * True when a page that the business doesn't own is about this business: it names them, and also shows
 * one of their phone numbers, their domain, their handle or their city. A name alone isn't enough,
 * since other businesses in other cities have the same name.
 */
export function matchesBusiness(html: string, url: string, facts: Facts): boolean {
  if (![...facts.names].some((n) => mentionsBusiness(html, n, url))) return false;
  // Nothing else known yet (the owner typed only a name): the name is all there is to go on.
  if (!facts.phones.size && !facts.domains.size && !facts.handles.size && !facts.cities.size) return true;
  const text = html.toLowerCase();
  const digits = text.replace(/[\s().\-+]/g, "");
  if ([...facts.phones].some((p) => digits.includes(p))) return true;
  if ([...facts.domains].some((d) => text.includes(d))) return true;
  if ([...facts.handles].some((h) => text.includes(`@${h}`) || text.includes(`/${h}`))) return true;
  return [...facts.cities].some((c) => text.includes(c));
}

const FREE_MAIL = /^(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton|protonmail|msn|uol|bol|terra|ig)\.[a-z.]+$/;

export interface PageClues {
  places: Candidate[];
  /** Links worth reading next: same-site order/contact pages and link-in-bio pages. */
  links: string[];
  phones: string[];
  emails: string[];
  handles: string[];
  names: string[];
  addresses: string[];
  cities: string[];
}

/** Reads a page for sales channels and new clues, without AI. */
export function cluesFromPage(html: string, pageUrl: string): PageClues {
  const site = extractFromSite(html, pageUrl);
  const out: PageClues = {
    places: site.places,
    links: [...site.pages.slice(0, MAX_SUB_PAGES), ...site.bios],
    phones: site.places.filter((p) => p.phone).map((p) => p.phone!),
    emails: [],
    handles: [],
    names: [],
    addresses: [],
    cities: [],
  };
  for (const m of html.matchAll(/mailto:([^"'?\s>]+)/gi)) out.emails.push(decodeURIComponent(m[1]!));
  for (const m of html.replace(/<[^>]+>/g, " ").matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) out.emails.push(m[0]);
  for (const p of site.places) {
    const s = p.url ? socialProfile(p.url) : null;
    if (s) out.handles.push(s.handle);
  }
  const og = /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i.exec(html);
  if (og) out.names.push(decode(og[1]!));
  // schema.org LocalBusiness data: other names, the address and the phone.
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data: unknown = JSON.parse(m[1]!);
      for (const node of flatten(data)) {
        for (const k of ["name", "legalName", "alternateName"]) if (typeof node[k] === "string") out.names.push(node[k] as string);
        if (typeof node.telephone === "string") out.phones.push(node.telephone);
        if (typeof node.email === "string") out.emails.push(node.email);
        const a = node.address as Record<string, unknown> | undefined;
        if (a && typeof a === "object") {
          const line = ["streetAddress", "addressLocality", "addressRegion"].map((k) => a[k]).filter((x) => typeof x === "string").join(", ");
          if (line) out.addresses.push(line);
          if (typeof a.addressLocality === "string") out.cities.push(a.addressLocality.toLowerCase());
        }
      }
    } catch {
      // not JSON
    }
  }
  return out;
}

function flatten(data: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 4 || !data || typeof data !== "object") return [];
  if (Array.isArray(data)) return data.flatMap((d) => flatten(d, depth + 1));
  const node = data as Record<string, unknown>;
  return [node, ...flatten(node["@graph"], depth + 1)];
}

function decode(s: string): string {
  return s.replace(/&amp;/g, "&").replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"');
}

/** Order, booking and contact pages read under each website. */
const MAX_SUB_PAGES = 4;

export interface CrawlLimits {
  /** Pages read, in all. */
  maxPages: number;
  /** Steps away from what the owner typed. */
  maxDepth: number;
  /** Search rounds: the first finds every presence, the next ones follow clues. */
  maxSearchRounds: number;
  /** Stops before a search round that would likely go past this, in millionths of a dollar. */
  costCapMicros: number;
  /** The whole lookup. */
  timeLimitMs: number;
}

export const DEFAULT_LIMITS: CrawlLimits = {
  maxPages: 25,
  maxDepth: 3,
  maxSearchRounds: 2,
  costCapMicros: 600_000,
  timeLimitMs: 90_000,
};

/** One step of the crawl, kept on the lookup to see why a place was found. */
export interface CrawlStep {
  clue: string;
  from: string | null;
  /** read: a page was loaded; search: it went to a search round; kept: a profile that can't be read; skipped: not followed. */
  did: "read" | "search" | "kept" | "skipped";
  why?: string;
  /** Places this step found, by name. */
  found?: string[];
}

export interface CrawlState {
  frontier: Frontier;
  facts: Facts;
  places: Candidate[];
  steps: CrawlStep[];
  pagesRead: number;
  /** Set when the crawl stopped on a limit. */
  stoppedBy: string | null;
  /**
   * Text of the business's own pages, kept in memory for the facts step and never stored. At most
   * OWN_PAGES_KEPT pages of OWN_PAGE_CHARS characters.
   */
  ownPages: { url: string; text: string }[];
  /** Photos, videos and logos seen on their own pages, as links. */
  assets: AssetInput[];
}

export function newCrawl(name: string): CrawlState {
  return { frontier: new Frontier(), facts: newFacts(name), places: [], steps: [], pagesRead: 0, stoppedBy: null, ownPages: [], assets: [] };
}

const OWN_PAGES_KEPT = 8;
const OWN_PAGE_CHARS = 6000;
const ASSETS_PER_PAGE = 12;
const ASSETS_KEPT = 40;

/** A page's readable text: title, description and body words, without scripts, styles or markup. */
export function pageText(html: string): string {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const desc = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html)?.[1] ?? "";
  const body = html
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode([title, desc, body].join("\n"))
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t\r]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Photos, videos and logos on a page, as absolute https links. Tracking pixels, icons and inline data are left out. */
export function assetsFromPage(html: string, pageUrl: string): AssetInput[] {
  const out = new Map<string, AssetInput>();
  const add = (raw: string | undefined, kind: AssetInput["kind"], description?: string | null) => {
    if (!raw || out.size >= ASSETS_PER_PAGE) return;
    let url: URL;
    try {
      url = new URL(decode(raw.trim()), pageUrl);
    } catch {
      return;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return;
    const s = url.toString();
    if (/(pixel|spacer|blank|tracking|1x1|favicon)\b/i.test(s) || s.length > 1000) return;
    if (!out.has(s)) out.set(s, { kind, url: s, pageUrl, description: description ? decode(description).slice(0, 200) : null });
  };
  const attr = (tag: string, name: string) => new RegExp(`\\b${name}=["']([^"']+)["']`, "i").exec(tag)?.[1];
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/gi)) {
    const content = attr(m[0], "content");
    add(content, content && /logo/i.test(content) ? "logo" : "photo");
  }
  for (const m of html.matchAll(/<meta[^>]+property=["']og:video(?::url)?["'][^>]*>/gi)) add(attr(m[0], "content"), "video");
  for (const m of html.matchAll(/<link[^>]+rel=["']apple-touch-icon[^"']*["'][^>]*>/gi)) add(attr(m[0], "href"), "logo");
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = attr(tag, "src") ?? attr(tag, "data-src");
    const alt = attr(tag, "alt") ?? null;
    if (!src || src.startsWith("data:")) continue;
    const width = Number(attr(tag, "width") ?? 0);
    if (width && width < 120) continue;
    if (/logo/i.test(`${src} ${alt ?? ""} ${attr(tag, "class") ?? ""}`)) add(src, "logo", alt);
    else if (!/\.svg(\?|$)/i.test(src)) add(src, "photo", alt);
  }
  for (const m of html.matchAll(/<(?:video|source)\b[^>]*>/gi)) {
    const src = attr(m[0], "src");
    if (src && /\.(mp4|webm|mov)(\?|$)/i.test(src)) add(src, "video");
  }
  return [...out.values()];
}

/** Adds what the owner typed. Typed clues count as theirs. */
export function seed(state: CrawlState, type: ClueType, value: string): Clue | null {
  const c = state.frontier.add(type, value, null, true);
  if (c) learn(state, c);
  return c;
}

/** Things the business owns become facts that tell their pages apart from other businesses'. */
function learn(state: CrawlState, c: Clue): void {
  if (!c.owned) return;
  if (c.type === "phone") state.facts.phones.add(phoneDigits(c.value));
  if (c.type === "handle") state.facts.handles.add(c.value);
  if (c.type === "email") {
    state.facts.emails.add(c.value);
    const domain = c.value.split("@")[1]!;
    if (!FREE_MAIL.test(domain)) state.facts.domains.add(domain);
  }
  if (c.type === "url" && !isClosedHost(c.value) && !isLinkInBio(c.value) && !platformFor(c.value)) {
    try {
      state.facts.domains.add(bareHost(new URL(c.value).hostname));
    } catch {
      // normalised URLs always parse
    }
  }
  if (c.type === "url") {
    const s = socialProfile(c.value);
    if (s) state.facts.handles.add(s.handle);
  }
}

function addPlace(state: CrawlState, step: CrawlStep, c: Candidate): void {
  state.places.push(c);
  (step.found ??= []).push(c.name);
}

/**
 * Reads the link clues on the queue, owned ones first, a few at a time, until none are left or a limit is hit.
 * Pages the business owns give high-confidence places and all their clues. Other pages count only
 * when they match the business, and then give medium-confidence places.
 */
export async function readLinks(
  state: CrawlState,
  fetchPage: PageFetcher,
  limits: CrawlLimits,
  deadline: number,
  log?: { warn(o: object, m: string): void },
): Promise<void> {
  while (state.frontier.pending(["url"])) {
    if (Date.now() > deadline) return void (state.stoppedBy ??= "time");
    const batch = state.frontier.take(["url"], 4, limits.maxDepth);
    if (!batch.length) return void (state.stoppedBy ??= "depth");
    await Promise.all(
      batch.map(async (clue) => {
        const step: CrawlStep = { clue: clueKey(clue), from: clue.from, did: "read" };
        state.steps.push(step);
        const social = socialCandidate(clue.value, clue.from ? "website" : "input", clue.owned ? "high" : "medium");
        if (social) {
          // Instagram, Facebook and TikTok can't be read without logging in: the link itself is the place.
          step.did = "kept";
          if (clue.owned) learn(state, { ...clue, type: "url" });
          addPlace(state, step, social);
          return;
        }
        if (isClosedHost(clue.value)) return void Object.assign(step, { did: "skipped", why: "closed_host" });
        const platform = platformFor(clue.value);
        if (platform && clue.owned) {
          // A delivery app or marketplace linked from their own page: theirs, no need to load it.
          step.did = "kept";
          addPlace(state, step, {
            kind: platform.kind, name: platform.name, label: DEFAULT_LABEL[platform.kind], url: clue.value, confidence: "high", origin: "website",
          });
          return;
        }
        if (state.pagesRead >= limits.maxPages) {
          state.stoppedBy ??= "pages";
          return void Object.assign(step, { did: "skipped", why: "page_limit" });
        }
        state.pagesRead++;
        let page: FetchedPage;
        try {
          page = await fetchPage(clue.value);
        } catch (err) {
          log?.warn({ err, url: clue.value }, "lookup: page did not load");
          return void Object.assign(step, { did: "skipped", why: "did_not_load" });
        }
        if (page.status >= 400) return void Object.assign(step, { did: "skipped", why: `status_${page.status}` });
        // Pages search said are theirs (website, link-in-bio) may be the website; other pages never are.
        absorbPage(state, clue, step, page, clue.owned || (clue.from?.startsWith("name:search") ?? false));
      }),
    );
  }
}

/** Takes the places and clues from a loaded page, if it is theirs or matches them. */
export function absorbPage(state: CrawlState, clue: Clue, step: CrawlStep, page: FetchedPage, mayBeSite = true): void {
  const host = bareHost(new URL(page.url).hostname);
  // A website of their own: typed, linked from their pages, or on a domain of theirs, and naming them.
  const owned =
    clue.owned ||
    (state.facts.domains.has(host) && [...state.facts.names].some((n) => mentionsBusiness(page.html, n, page.url)));
  if (!owned && !matchesBusiness(page.html, page.url, state.facts)) {
    step.did = "skipped";
    step.why = "not_this_business";
    return;
  }
  const confidence: Confidence = owned ? "high" : "medium";
  const found = cluesFromPage(page.html, page.url);
  const theirSite = mayBeSite && !platformFor(page.url) && !isLinkInBio(page.url) && !isClosedHost(page.url);
  if (theirSite && (clue.depth === 0 || !state.places.some((p) => p.kind === "website"))) {
    const origin = clue.from === null ? "input" : "search";
    addPlace(state, step, { kind: "website", name: "Your website", label: siteLabel(page.html), url: page.url, confidence, origin });
  }
  // Places only from pages that are, or may be, theirs (their site, a link-in-bio page): a directory's links
  // include its own Instagram and Facebook. Directory pages that match them still give clues for search.
  if (owned || mayBeSite) for (const p of found.places) addPlace(state, step, { ...p, confidence: lowerConfidence(p.confidence, confidence) });
  const add = (type: ClueType, v: string) => {
    const c = state.frontier.add(type, v, clue, owned);
    if (c) learn(state, c);
  };
  if (owned) {
    learn(state, { ...clue, value: page.url });
    if (state.ownPages.length < OWN_PAGES_KEPT && !state.ownPages.some((p) => p.url === page.url)) {
      state.ownPages.push({ url: page.url, text: pageText(page.html).slice(0, OWN_PAGE_CHARS) });
    }
    for (const a of assetsFromPage(page.html, page.url)) {
      if (state.assets.length < ASSETS_KEPT && !state.assets.some((x) => x.url === a.url)) state.assets.push(a);
    }
    for (const l of found.links) add("url", l);
    for (const n of found.names) state.facts.names.add(n);
    for (const city of found.cities) state.facts.cities.add(city);
  }
  // Social and platform links lead to more places; phones, emails, handles, names and addresses go to search.
  // Their places' links are already places: marked seen so they aren't taken twice.
  for (const p of found.places) if (p.url) state.frontier.visit("url", p.url, clue, owned);
  for (const v of found.phones) add("phone", v);
  for (const v of found.emails) {
    const email = state.frontier.add("email", v, clue, owned);
    if (email) learn(state, email);
    const domain = v.toLowerCase().split("@")[1];
    // A business email on another domain points to another site of theirs (catering, a second brand).
    if (email && owned && domain && !FREE_MAIL.test(domain) && domain !== host) {
      const site = state.frontier.add("url", `https://${domain}`, email, true);
      if (site) learn(state, site);
    }
  }
  // Handles here come from profile links, already followed as links: they only help tell their pages apart.
  if (owned) for (const v of found.handles) state.facts.handles.add(v);
  for (const v of found.names) add("name", v);
  for (const v of found.addresses) add("address", v);
}

/** Clues that can't be read, for the next search round: written as the searches to run. */
export function searchClues(state: CrawlState, name: string, n = 8): { clues: Clue[]; lines: string[] } {
  const clues = state.frontier.take(["handle", "phone", "email", "name", "address"], n);
  const lines = clues.map((c) => {
    switch (c.type) {
      case "handle":
        return `@${c.value} (find which network it is on, and what it links to)`;
      case "phone":
        return `phone ${c.value} (find listings and WhatsApp with this number)`;
      case "email":
        return `email ${c.value}`;
      case "name":
        return `also known as "${c.value}"`;
      case "address":
        return `address ${c.value} (find "${name}" listings at this address)`;
      default:
        return c.value;
    }
  });
  for (const c of clues) state.steps.push({ clue: clueKey(c), from: c.from, did: "search" });
  return { clues, lines };
}
