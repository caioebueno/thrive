// What we know about a business, as facts: one key, one value, how sure we are and where it came from.
// The catalog below is the list of keys. It is general on purpose: it fits a café, a plumber, a shop or a coach.

export type FactSourceName = "owner" | "crawl" | "meta" | "social" | "web";
export type FactConfidence = "low" | "medium" | "high";
/** A string, or a short list of strings for list keys. */
export type FactValue = string | string[];

export interface FactDef {
  key: string;
  /** What to put there, in words Claude and staff both read. */
  about: string;
  list?: boolean;
  /** Who can fill it. Claude is only asked for the crawl keys. */
  from: FactSourceName[];
}

export const FACT_KEYS: FactDef[] = [
  { key: "business.name", about: "The name customers know the business by", from: ["owner", "crawl"] },
  { key: "business.category", about: "What kind of business it is, in a few words (e.g. bakery, dental clinic, online clothing shop)", from: ["owner", "crawl", "meta", "social"] },
  { key: "business.description", about: "One or two sentences on what the business does, in its own words", from: ["crawl", "social"] },
  { key: "business.found_online", about: "Where the owner said people find them online", from: ["owner"] },
  { key: "offer.main", about: "The main products or services it sells", list: true, from: ["crawl"] },
  { key: "offer.prices", about: "Prices shown, as 'item: price' (e.g. 'Classic box: $29')", list: true, from: ["crawl"] },
  { key: "offer.promotions", about: "Current offers, discounts or free delivery thresholds", list: true, from: ["crawl"] },
  { key: "audience", about: "Who the customers are, as the business describes them", from: ["crawl"] },
  { key: "area.served", about: "Where it serves or delivers (city, radius, regions, nationwide, online only)", from: ["owner", "crawl"] },
  { key: "area.locations", about: "Street addresses of its shops or offices", list: true, from: ["crawl"] },
  { key: "hours", about: "Opening or service hours", from: ["crawl"] },
  { key: "contact.phone", about: "Phone numbers customers can call", list: true, from: ["owner", "crawl"] },
  { key: "contact.email", about: "Email addresses for customers", list: true, from: ["crawl"] },
  { key: "web.domains", about: "Website domains of the business", list: true, from: ["crawl"] },
  { key: "social.handles", about: "Social media handles of the business", list: true, from: ["crawl", "social"] },
  { key: "social.accounts", about: "Every public social account we read, with its link", list: true, from: ["social"] },
  { key: "social.followers", about: "Followers on each account", list: true, from: ["social"] },
  { key: "social.top_content", about: "Their posts people reacted to most in the last year, with counts and links", list: true, from: ["social"] },
  { key: "social.posting_rhythm", about: "How often each account posts, and when it last did", list: true, from: ["social"] },
  { key: "social.engagement_rate", about: "Reactions per post as a share of followers, per account", list: true, from: ["social"] },
  { key: "social.formats", about: "Which formats (reels, photos, videos, carousels) get the most reactions", list: true, from: ["social"] },
  { key: "social.themes", about: "What their posts are about and how they say it, and what the best ones have in common", list: true, from: ["social"] },
  { key: "brand.voice", about: "How it talks to customers: tone and typical words (e.g. warm, playful, uses first names)", from: ["crawl"] },
  { key: "brand.selling_points", about: "What it says makes it different (e.g. family-run since 1998, same-day delivery)", list: true, from: ["crawl"] },
  { key: "proof.reviews", about: "Ratings or review counts it shows (e.g. 4.8 stars from 320 Google reviews)", list: true, from: ["crawl"] },
  { key: "meta.page", about: "The Facebook Page the owner chose", from: ["meta"] },
  { key: "meta.ad_accounts", about: "Ad accounts the owner can reach, with currency", list: true, from: ["meta"] },
  { key: "meta.lifetime_spend", about: "What the chosen ad account has spent in all, in its currency", from: ["meta"] },
  { key: "tracking.pixel", about: "Meta pixels on the chosen ad account and when each last fired", list: true, from: ["meta"] },
  { key: "tracking.events", about: "Events the pixel receives (e.g. Purchase, Lead)", list: true, from: ["meta"] },
  { key: "budget.weekly", about: "The most Thrive spends a week", from: ["owner"] },
  { key: "owner.notes", about: "What the owner told us we missed", from: ["owner"] },
];

const BY_KEY = new Map(FACT_KEYS.map((d) => [d.key, d]));

export function factDef(key: string): FactDef | undefined {
  return BY_KEY.get(key);
}

/** The keys Claude fills from crawled pages. */
export const CRAWL_KEYS = FACT_KEYS.filter((d) => d.from.includes("crawl") && d.key !== "business.name");

export interface FactInput {
  key: string;
  value: FactValue;
  confidence: FactConfidence;
  sourceUrl?: string | null;
  evidence?: string | null;
}

export interface FactRecord extends FactInput {
  id: string;
  source: FactSourceName;
  lookupId: string | null;
  metaReadId: string | null;
  observedAt: Date;
  replacedAt: Date | null;
}

/**
 * Cleans facts that came from a model or a page: known keys, the right shape, short values, at most one per key.
 * Lists are capped at 12 items and every string at 300 characters; evidence at 200.
 */
export function cleanFacts(raw: unknown, allowed: Set<string> = new Set(FACT_KEYS.map((d) => d.key))): FactInput[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, FactInput>();
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : null);
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const key = str(r.key, 60);
    if (!key || !allowed.has(key) || out.has(key)) continue;
    const def = BY_KEY.get(key)!;
    let value: FactValue | null;
    if (Array.isArray(r.value)) {
      const items = [...new Set(r.value.map((v) => str(v, 300)).filter((v): v is string => v !== null))].slice(0, 12);
      value = items.length ? (def.list ? items : items.join("; ")) : null;
    } else {
      const v = str(r.value, 300);
      value = v === null ? null : def.list ? [v] : v;
    }
    if (value === null) continue;
    const confidence = r.confidence === "high" || r.confidence === "low" ? r.confidence : "medium";
    let sourceUrl = str(r.source_url ?? r.sourceUrl, 500);
    if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) sourceUrl = null;
    out.set(key, { key, value, confidence, sourceUrl, evidence: str(r.evidence, 200) });
  }
  return [...out.values()];
}

const RANK: Record<FactConfidence, number> = { high: 3, medium: 2, low: 1 };

export interface ProfileEntry {
  key: string;
  value: FactValue;
  confidence: FactConfidence;
  source: FactSourceName;
  sourceUrl: string | null;
  observedAt: Date;
}

/**
 * The best current value for each key: what the plan writer reads. Replaced facts are left out. The owner's answer
 * wins, then the surest, then the newest. Keys come out in catalog order.
 */
export function buildProfile(facts: Pick<FactRecord, "key" | "value" | "confidence" | "source" | "sourceUrl" | "observedAt" | "replacedAt">[]): ProfileEntry[] {
  const best = new Map<string, ProfileEntry>();
  const score = (f: ProfileEntry) => [f.source === "owner" ? 1 : 0, RANK[f.confidence], f.observedAt.getTime()];
  for (const f of facts) {
    if (f.replacedAt) continue;
    const entry: ProfileEntry = { key: f.key, value: f.value, confidence: f.confidence, source: f.source, sourceUrl: f.sourceUrl ?? null, observedAt: f.observedAt };
    const cur = best.get(f.key);
    if (!cur) {
      best.set(f.key, entry);
      continue;
    }
    const a = score(entry);
    const b = score(cur);
    const better = a[0]! !== b[0]! ? a[0]! > b[0]! : a[1]! !== b[1]! ? a[1]! > b[1]! : a[2]! > b[2]!;
    if (better) best.set(f.key, entry);
  }
  const order = new Map(FACT_KEYS.map((d, i) => [d.key, i]));
  return [...best.values()].sort((x, y) => (order.get(x.key) ?? 999) - (order.get(y.key) ?? 999));
}

/** The owner's own answers, as facts. Built when read, not stored, so they always match what the owner last said. */
export function ownerFacts(b: {
  name: string;
  presence: string | null;
  phone: string | null;
  userNotes: string | null;
  /** "What do you do?" and the city from Find your business. */
  description?: string | null;
  city?: string | null;
  weeklyBudget: string | null;
  updatedAt: Date;
}): FactRecord[] {
  const rows: [string, string | null][] = [
    ["business.name", b.name],
    ["business.category", b.description ?? null],
    ["area.served", b.city ?? null],
    ["business.found_online", b.presence],
    ["contact.phone", b.phone],
    ["budget.weekly", b.weeklyBudget],
    ["owner.notes", b.userNotes],
  ];
  return rows
    .filter((r): r is [string, string] => Boolean(r[1]))
    .map(([key, v]) => ({
      id: `owner:${key}`,
      key,
      value: factDef(key)?.list ? [v] : v,
      confidence: "high" as const,
      source: "owner" as const,
      sourceUrl: null,
      evidence: null,
      lookupId: null,
      metaReadId: null,
      observedAt: b.updatedAt,
      replacedAt: null,
    }));
}
