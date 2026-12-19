import { ScrapeError } from "./scrapeCreators.js";

// Meta's Ad Library, read through ScrapeCreators (the same key as the social reader). The ad researcher uses it to
// find ads that other businesses like this one are running now. The library shows no results, so the best public
// sign that an ad works is that its owner has kept paying for it for a long time: we sort by that.

const SEARCH_URL = "https://api.scrapecreators.com/v1/facebook/adLibrary/search/ads";
const TIMEOUT_MS = 30_000;
/** Ads one search returns to the agent. */
export const LIBRARY_MAX_ADS = 12;
/** Below this, an ad is too new to say anything about how it does. */
export const LONG_RUNNING_DAYS = 30;

export interface LibraryAd {
  /** Meta's Ad Library id */
  id: string;
  /** The ad's page in the Ad Library, for a person to open */
  url: string;
  page: string;
  /** YYYY-MM-DD */
  running_since: string | null;
  days_running: number | null;
  /** How many versions of the ad the advertiser runs; several often means they're testing what works. */
  versions: number;
  format: "image" | "video" | "carousel" | "other";
  text: string;
  headline: string | null;
  button: string | null;
  link: string | null;
  image_url: string | null;
}

export interface LibrarySearch {
  /** Words to look for in the ads, like "lunch special tacos" */
  query: string;
  /** Two-letter country code, or ALL */
  country: string;
}

export interface AdLibrarySource {
  search(q: LibrarySearch): Promise<LibraryAd[]>;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown, max: number): string | null => {
  const s = typeof v === "string" ? v : typeof obj(v).text === "string" ? (obj(v).text as string) : null;
  const t = s?.replace(/\s+/g, " ").trim();
  // Dynamic ads hold placeholders like {{product.name}} instead of words.
  if (!t || /^\{\{.*\}\}$/.test(t)) return null;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const https = (v: unknown): string | null => (typeof v === "string" && /^https:\/\//i.test(v) ? v.slice(0, 500) : null);

function toDay(v: unknown): Date | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  if (n != null) return new Date(n < 1e12 ? n * 1000 : n);
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** The ads in one search answer, longest-running first. Anything we can't read is skipped, never guessed. */
export function parseLibraryAds(j: unknown, now: Date): LibraryAd[] {
  const list = obj(j).searchResults ?? obj(j).results ?? obj(j).ads;
  if (!Array.isArray(list)) return [];
  const out = new Map<string, LibraryAd>();
  for (const raw of list) {
    const r = obj(raw);
    const id = String(r.ad_archive_id ?? r.adArchiveID ?? r.id ?? "");
    if (!/^\d{5,30}$/.test(id) || out.has(id)) continue;
    const s = obj(r.snapshot);
    const cards = Array.isArray(s.cards) ? s.cards.map(obj) : [];
    const videos = Array.isArray(s.videos) ? s.videos.map(obj) : [];
    const images = Array.isArray(s.images) ? s.images.map(obj) : [];
    const display = String(s.display_format ?? "").toUpperCase();
    const format: LibraryAd["format"] =
      display === "CAROUSEL" || display === "DCO" || cards.length > 1 ? "carousel" : display === "VIDEO" || videos.length ? "video" : display === "IMAGE" || images.length ? "image" : "other";
    const words = text(s.body, 400) ?? text(cards[0]?.body, 400) ?? "";
    const start = toDay(r.start_date ?? r.startDate);
    const days = start ? Math.max(0, Math.floor((now.getTime() - start.getTime()) / 86_400_000)) : null;
    const image =
      https(images[0]?.resized_image_url) ??
      https(images[0]?.original_image_url) ??
      https(videos[0]?.video_preview_image_url) ??
      https(cards[0]?.resized_image_url) ??
      https(cards[0]?.video_preview_image_url);
    out.set(id, {
      id,
      url: `https://www.facebook.com/ads/library/?id=${id}`,
      page: text(r.page_name ?? s.page_name, 120) ?? "Unknown page",
      running_since: start ? start.toISOString().slice(0, 10) : null,
      days_running: days,
      versions: Math.max(1, Number(r.collation_count) || 1),
      format,
      text: words,
      headline: text(s.title, 120) ?? text(cards[0]?.title, 120),
      button: text(s.cta_text, 40) ?? (typeof s.cta_type === "string" && s.cta_type !== "NO_BUTTON" ? s.cta_type : null),
      link: https(s.link_url) ?? https(cards[0]?.link_url),
      image_url: image,
    });
  }
  return [...out.values()].sort((a, b) => (b.days_running ?? -1) - (a.days_running ?? -1) || b.versions - a.versions);
}

type Fetch = typeof fetch;

export function scrapeCreatorsAdLibrary(apiKey: string, opts: { fetch?: Fetch; now?: () => Date } = {}): AdLibrarySource {
  const doFetch = opts.fetch ?? fetch;
  return {
    async search(q) {
      const params = new URLSearchParams({ query: q.query, country: q.country, status: "ACTIVE", trim: "true" });
      const res = await doFetch(`${SEARCH_URL}?${params}`, { headers: { "x-api-key": apiKey, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body = (await res.json().catch(() => null)) as Json | null;
      if (!res.ok) throw new ScrapeError(`ad library search answered ${res.status}`, res.status);
      if (body && body.success === false) throw new ScrapeError(`ad library search: ${String(body.message ?? body.error ?? "").slice(0, 120)}`, 422);
      return parseLibraryAds(body, opts.now?.() ?? new Date());
    },
  };
}
