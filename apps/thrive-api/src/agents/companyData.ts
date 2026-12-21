import type { BusinessStore, PlaceRecord } from "../lib/businessStore.js";
import { buildProfile, factDef, FACT_KEYS, ownerFacts, type FactRecord, type FactValue, type ProfileEntry } from "../lib/facts.js";
import type { AssetRecord, GatherStore, PastAdRow, SocialAccountRow } from "../lib/gather.js";

// Everything the ad-plan agents may read about ONE business, loaded once at the start of a run. Every agent tool
// reads from this snapshot, so an agent can't reach another business, and lookups take no database round trip.
// The snapshot holds parsed data only (facts, totals, captions, links), never pages or raw API answers.

export interface CompanyData {
  businessId: string;
  name: string;
  /** Best current value per key: the owner's answer wins, then the surest, then the newest. */
  profile: ProfileEntry[];
  /** Current facts from every source, with ids, so an agent can quote where a fact came from. */
  facts: FactRecord[];
  pastAds: PastAdRow[];
  assets: AssetRecord[];
  socialAccounts: SocialAccountRow[];
  /** Places on the owner's list. */
  places: PlaceRecord[];
  /** The owner's weekly budget in cents, when they set one. */
  weeklyBudgetCents?: number | null;
  loadedAt: Date;
}

export interface CompanySources {
  business: BusinessStore;
  gather: GatherStore;
  now: () => Date;
}

/** Loads the snapshot for the owner's business, or null when they have none yet. */
export async function loadCompanyData(src: CompanySources, userId: string): Promise<CompanyData | null> {
  const b = await src.business.getBusiness(userId);
  if (!b) return null;
  const [stored, pastAds, assets, socialAccounts, places, budget, identity] = await Promise.all([
    src.gather.listFacts(b.id),
    src.gather.listPastAds(b.id),
    src.gather.listAssets(b.id),
    src.gather.listSocialAccounts(b.id),
    src.business.listPlaces(b.id),
    src.business.getBudget(userId),
    src.business.getIdentity(userId),
  ]);
  const now = src.now();
  const owner = ownerFacts({
    name: b.name,
    presence: b.presence,
    phone: identity?.phone ?? null,
    userNotes: null,
    description: identity?.description ?? null,
    city: identity?.city ?? null,
    weeklyBudget: budget?.weeklyCents != null ? `${money(budget.weeklyCents, budget.currency, budget.weeklyCents % 100 === 0)} a week` : null,
    updatedAt: now,
  });
  const facts = [...owner, ...stored.filter((f) => !f.replacedAt)];
  return {
    businessId: b.id,
    name: b.name,
    profile: buildProfile(facts),
    facts,
    pastAds,
    assets,
    socialAccounts,
    places: places.filter((p) => p.confirmed),
    weeklyBudgetCents: budget?.weeklyCents ?? null,
    loadedAt: now,
  };
}

// ---------- Facts ----------

export interface FactOut {
  id: string;
  key: string;
  value: FactValue;
  confidence: string;
  source: string;
  source_url: string | null;
  evidence: string | null;
  observed: string;
}

/**
 * Facts by key or key prefix ("offer" matches offer.main, offer.prices…). best_only gives the one best value per key,
 * as the brief uses; otherwise every current value, so a reviewer can see when sources disagree.
 */
export function getFacts(d: CompanyData, opts: { keys?: string[]; bestOnly?: boolean }): FactOut[] {
  const wanted = (key: string) =>
    !opts.keys?.length || opts.keys.some((k) => key === k || key.startsWith(k.endsWith(".") ? k : `${k}.`));
  const best = new Set(d.profile.map((p) => `${p.key}|${p.source}|${p.observedAt.getTime()}`));
  const order = new Map(FACT_KEYS.map((f, i) => [f.key, i]));
  return d.facts
    .filter((f) => wanted(f.key))
    .filter((f) => !opts.bestOnly || best.has(`${f.key}|${f.source}|${f.observedAt.getTime()}`))
    .sort((a, b) => (order.get(a.key) ?? 999) - (order.get(b.key) ?? 999))
    .map((f) => ({
      id: f.id,
      key: f.key,
      value: f.value,
      confidence: f.confidence,
      source: f.source,
      source_url: f.sourceUrl ?? null,
      evidence: f.evidence ?? null,
      observed: f.observedAt.toISOString().slice(0, 10),
    }));
}

// ---------- Past ads ----------

export type AdGroupBy = "ad" | "campaign" | "month";
export type AdSort = "spend" | "results" | "cost_per_result";

export interface AdTotals {
  /** Ad id, campaign id or month (YYYY-MM). */
  id: string;
  name: string;
  currency: string;
  spend: string;
  spend_cents: number;
  impressions: number;
  clicks: number;
  ctr: string | null;
  results: number;
  sales: number;
  sign_ups: number;
  calls: number;
  messages: number;
  cost_per_result: string | null;
  months: number;
  /** For ads: the text people saw. */
  headline?: string | null;
  text?: string | null;
  link?: string | null;
  objective?: string | null;
  status?: string | null;
}

/** Results are every outcome we count: sales, sign-ups, calls and messages. */
const resultsOf = (r: Pick<PastAdRow, "sales" | "signUps" | "calls" | "messages">) => r.sales + r.signUps + r.calls + r.messages;

/**
 * Past ads added up, so an agent reads a 10-line table instead of thousands of month rows. Totals never mix
 * currencies: two ad accounts in different currencies give separate rows.
 */
export function pastAdTotals(
  d: CompanyData,
  opts: { groupBy: AdGroupBy; months?: number; sort?: AdSort; limit?: number },
): { rows: AdTotals[]; total_rows: number; period: string } {
  const since = opts.months ? monthsAgo(d.loadedAt, opts.months) : null;
  const rows = d.pastAds.filter((r) => !since || r.month >= since);
  const groups = new Map<string, { t: AdTotals; monthsSeen: Set<string> }>();
  for (const r of rows) {
    const month = r.month.toISOString().slice(0, 7);
    const [id, name] =
      opts.groupBy === "ad" ? [r.adId, r.adName] : opts.groupBy === "campaign" ? [r.campaignId, r.campaignName] : [month, month];
    const key = `${id}|${r.currency}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        t: {
          id, name, currency: r.currency, spend: "", spend_cents: 0, impressions: 0, clicks: 0, ctr: null, results: 0,
          sales: 0, sign_ups: 0, calls: 0, messages: 0, cost_per_result: null, months: 0,
          ...(opts.groupBy === "ad"
            ? { headline: r.creativeTitle, text: r.creativeBody, link: r.creativeLinkUrl, objective: r.objective, status: r.status }
            : {}),
        },
        monthsSeen: new Set(),
      };
      groups.set(key, g);
    }
    const t = g.t;
    // Rows come newest first; keep the first ad text we see, from any month.
    if (opts.groupBy === "ad") {
      t.headline ??= r.creativeTitle;
      t.text ??= r.creativeBody;
      t.link ??= r.creativeLinkUrl;
    }
    t.spend_cents += r.spendCents;
    t.impressions += r.impressions;
    t.clicks += r.clicks;
    t.sales += r.sales;
    t.sign_ups += r.signUps;
    t.calls += r.calls;
    t.messages += r.messages;
    t.results += resultsOf(r);
    g.monthsSeen.add(month);
  }
  const out = [...groups.values()].map(({ t, monthsSeen }) => ({
    ...t,
    months: monthsSeen.size,
    spend: money(t.spend_cents, t.currency),
    ctr: t.impressions ? `${((t.clicks / t.impressions) * 100).toFixed(2)}%` : null,
    cost_per_result: t.results ? money(Math.round(t.spend_cents / t.results), t.currency) : null,
  }));
  const sort = opts.sort ?? (opts.groupBy === "month" ? undefined : "spend");
  if (sort === "spend") out.sort((a, b) => b.spend_cents - a.spend_cents);
  else if (sort === "results") out.sort((a, b) => b.results - a.results);
  else if (sort === "cost_per_result") {
    // Cheapest first; ads with no results go last.
    const cpr = (t: AdTotals) => (t.results ? t.spend_cents / t.results : Infinity);
    out.sort((a, b) => cpr(a) - cpr(b));
  } else out.sort((a, b) => b.id.localeCompare(a.id));
  return {
    rows: out.slice(0, clamp(opts.limit ?? 10, 1, 50)),
    total_rows: out.length,
    period: since ? `since ${since.toISOString().slice(0, 7)}` : "all we have",
  };
}

// ---------- Assets ----------

export interface AssetOut {
  id: string;
  kind: string;
  url: string;
  page_url: string | null;
  description: string | null;
  source: string;
}

/** Photos, videos and logos, matched by their description, so an agent can pick images by reading. */
export function findAssets(d: CompanyData, opts: { kind?: string; query?: string; limit?: number }): AssetOut[] {
  let list = d.assets.filter((a) => !opts.kind || a.kind === opts.kind);
  const terms = opts.query ? tokens(opts.query) : [];
  if (terms.length) {
    list = list
      .map((a) => ({ a, s: score(terms, `${a.description ?? ""} ${a.pageUrl ?? ""}`) }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .map((x) => x.a);
  }
  return list.slice(0, clamp(opts.limit ?? 12, 1, 40)).map((a) => ({
    id: a.id,
    kind: a.kind,
    url: a.url,
    page_url: a.pageUrl ?? null,
    description: a.description ?? null,
    source: a.source,
  }));
}

// ---------- Search ----------

export interface SearchHit {
  type: "fact" | "past_ad" | "asset" | "social_account" | "place";
  id: string;
  title: string;
  text: string;
  score: number;
}

/**
 * One search over everything stored for the business: facts, past ad copy, asset descriptions, social profiles and
 * places. Word match with stems ("deliver" finds "delivery"), best first. A business has hundreds of rows, not
 * millions, so this runs in memory on the snapshot in well under a millisecond.
 */
export function searchCompany(d: CompanyData, query: string, limit = 8): SearchHit[] {
  const terms = tokens(query);
  if (!terms.length) return [];
  const docs: Omit<SearchHit, "score">[] = [];
  for (const f of d.facts) {
    const v = Array.isArray(f.value) ? f.value.join("; ") : f.value;
    docs.push({ type: "fact", id: f.id, title: `${f.key} (${f.source}, ${f.confidence})`, text: `${v}${f.evidence ? ` | "${f.evidence}"` : ""}` });
  }
  const ads = new Map<string, PastAdRow>();
  for (const r of d.pastAds) if (!ads.has(r.adId)) ads.set(r.adId, r);
  for (const r of ads.values()) {
    docs.push({
      type: "past_ad",
      id: r.adId,
      title: `${r.adName} (campaign: ${r.campaignName})`,
      text: [r.creativeTitle, r.creativeBody, r.creativeLinkUrl].filter(Boolean).join(" | "),
    });
  }
  for (const a of d.assets) docs.push({ type: "asset", id: a.id, title: `${a.kind}: ${a.url}`, text: a.description ?? "" });
  for (const s of d.socialAccounts) {
    docs.push({ type: "social_account", id: `${s.network}:${s.handle}`, title: `${s.network} @${s.handle}`, text: [s.name, s.bio].filter(Boolean).join(" | ") });
  }
  for (const p of d.places) docs.push({ type: "place", id: p.id, title: `${p.name} (${p.label})`, text: [p.kind, p.url, p.phone].filter(Boolean).join(" | ") });
  return docs
    .map((doc) => ({ ...doc, text: doc.text.slice(0, 400), score: score(terms, `${doc.title} ${doc.text}`) }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, clamp(limit, 1, 25));
}

const STOP = new Set(
  "a an and are as at be by do for from has have how in is it of on or our that the their them they this to was what when where which who why with you your".split(" "),
);

/** Lowercase words without accents, two letters or more, common words dropped. */
export function tokens(text: string): string[] {
  return [
    ...new Set(
      text
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9$%]+/)
        .filter((w) => w.length >= 2 && !STOP.has(w)),
    ),
  ];
}

/** How well a text matches: whole words count 2, a word that starts with the term (a stem) counts 1. */
function score(terms: string[], text: string): number {
  const words = tokens(text);
  let s = 0;
  for (const t of terms) {
    if (words.includes(t)) s += 2;
    else if (t.length >= 4 && words.some((w) => w.startsWith(t) || t.startsWith(w) && w.length >= 4)) s += 1;
  }
  return s;
}

// ---------- The brief ----------

const BRIEF_MAX = 7000;

/**
 * The company brief: about a page of plain text every agent gets at the start, so most questions need no lookup.
 * Built from the snapshot each time, so it can't go stale, and the same data gives the same text, which lets the
 * model provider cache it across every agent in a run. Unsure facts are marked, and missing ones listed, so agents
 * don't fill gaps by guessing.
 */
export function companyBrief(d: CompanyData): string {
  const p = new Map(d.profile.map((e) => [e.key, e]));
  const val = (key: string): string | null => {
    const e = p.get(key);
    if (!e) return null;
    const v = Array.isArray(e.value) ? e.value.join("; ") : e.value;
    return e.confidence === "low" ? `${v} (unsure)` : v;
  };
  const lines: string[] = [`# ${d.name}`];
  const section = (title: string, rows: [string, string | null][]) => {
    const kept = rows.filter((r): r is [string, string] => Boolean(r[1]));
    if (!kept.length) return;
    lines.push("", `## ${title}`, ...kept.map(([label, v]) => `- ${label}: ${v}`));
  };
  section("The business", [
    ["Kind of business", val("business.category")],
    ["What they do", val("business.description")],
    ["Owner says people find them at", val("business.found_online")],
  ]);
  section("What they sell", [
    ["Main products or services", val("offer.main")],
    ["Prices", val("offer.prices")],
    ["Current offers", val("offer.promotions")],
  ]);
  section("Customers and area", [
    ["Customers", val("audience")],
    ["Area served", val("area.served")],
    ["Locations", val("area.locations")],
    ["Hours", val("hours")],
  ]);
  section("Brand", [
    ["Voice", val("brand.voice")],
    ["What makes them different", val("brand.selling_points")],
    ["Reviews", val("proof.reviews")],
  ]);
  if (d.places.length) {
    lines.push("", "## Where they sell", ...d.places.slice(0, 10).map((pl) => `- ${pl.name} (${pl.label})${pl.url ? `: ${pl.url}` : pl.phone ? `: ${pl.phone}` : ""}`));
  }
  const read = d.socialAccounts.filter((s) => s.status === "read");
  if (read.length || p.has("social.themes")) {
    lines.push("", "## Social");
    for (const s of read.slice(0, 6)) {
      lines.push(`- ${s.network} @${s.handle}: ${s.followers != null ? `${s.followers.toLocaleString("en-US")} followers` : "followers unknown"}, ${s.postsRead} posts read`);
    }
    for (const [label, key] of [["What they post about", "social.themes"], ["Formats that work", "social.formats"], ["Posting rhythm", "social.posting_rhythm"]] as const) {
      const v = val(key);
      if (v) lines.push(`- ${label}: ${v}`);
    }
  }
  lines.push("", "## Past ads");
  if (!d.pastAds.length) {
    lines.push("- No past ads stored. Either they never ran ads, or we haven't read Meta yet.");
  } else {
    const year = pastAdTotals(d, { groupBy: "ad", months: 12 });
    const all = pastAdTotals(d, { groupBy: "ad", limit: 50 });
    const byCurrency = new Map<string, { spend: number; results: number }>();
    for (const r of all.rows) {
      const c = byCurrency.get(r.currency) ?? { spend: 0, results: 0 };
      c.spend += r.spend_cents;
      c.results += r.results;
      byCurrency.set(r.currency, c);
    }
    for (const [cur, t] of byCurrency) {
      lines.push(`- All stored history: ${money(t.spend, cur)} spent, ${t.results.toLocaleString("en-US")} results${t.results ? `, ${money(Math.round(t.spend / t.results), cur)} per result` : ""}, ${all.total_rows} ads.`);
    }
    const best = pastAdTotals(d, { groupBy: "ad", months: 12, sort: "cost_per_result", limit: 3 }).rows.filter((r) => r.results > 0);
    if (best.length) {
      lines.push("- Cheapest results in the last 12 months:");
      for (const r of best) lines.push(`  - "${r.name}": ${r.cost_per_result} per result, ${r.results} results, ${r.spend} spent${r.headline ? `. Headline: "${r.headline.slice(0, 80)}"` : ""}`);
    }
    const wasted = year.rows.filter((r) => r.results === 0 && r.spend_cents > 0).slice(0, 2);
    for (const r of wasted) lines.push(`- No results in the last 12 months: "${r.name}", ${r.spend} spent`);
  }
  section("Tracking and budget", [
    ["Pixel", val("tracking.pixel")],
    ["Events the pixel gets", val("tracking.events")],
    ["Weekly budget", val("budget.weekly")],
  ]);
  const photos = d.assets.filter((a) => a.kind === "photo").length;
  const videos = d.assets.filter((a) => a.kind === "video").length;
  const logos = d.assets.filter((a) => a.kind === "logo").length;
  lines.push("", "## Photos and videos", `- ${photos} photos, ${videos} videos, ${logos} logos stored. Use find_assets to pick some.`);

  const missing = ["offer.main", "offer.prices", "audience", "area.served", "hours", "brand.voice", "proof.reviews", "tracking.pixel"]
    .filter((k) => !p.has(k))
    .map((k) => factDef(k)?.key ?? k);
  if (missing.length) lines.push("", "## We don't know yet", `- ${missing.join(", ")}. Don't guess these: say they're unknown.`);

  const text = lines.join("\n");
  return text.length > BRIEF_MAX ? `${text.slice(0, BRIEF_MAX - 40).replace(/\n[^\n]*$/, "")}\n- (cut short; use the tools for more)` : text;
}

// ---------- Helpers ----------

export function money(minor: number, currency: string, whole = false): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, ...(whole ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : {}) }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

function monthsAgo(now: Date, n: number): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1), 1));
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}
