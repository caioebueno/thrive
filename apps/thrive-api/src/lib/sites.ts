import { randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * Site recordings: the team makes a data store for a customer, the customer's site runs @thriveowners/recorder with the
 * store's public key, and the recorder posts batches to /v1/collect/:key. This file holds the wire format, the
 * limits and the small pure helpers; siteStore.ts saves it all.
 */

/** Most compressed recording a single visit may keep. Past it the recorder is told to stop recording. */
export const SESSION_RECORDING_CAP_BYTES = 25 * 1024 * 1024;
/** Largest batch body the collect route accepts. A first rrweb snapshot of a heavy page can be a few MB. */
export const COLLECT_BODY_LIMIT = 6 * 1024 * 1024;

const KEY_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** A new public store key, like ds_8f2k1m9q4x7w3b5n: "ds_" and 16 characters, unambiguous lowercase. */
export function newStoreKey(): string {
  const bytes = randomBytes(16);
  let out = "ds_";
  for (const b of bytes) out += KEY_ALPHABET[b % KEY_ALPHABET.length];
  return out;
}

export const STORE_KEY_RE = /^ds_[0-9a-z]{16}$/;

/**
 * "https://www.TacoLoco.com/menu" or "tacoloco.com" → "tacoloco.com". Null when it isn't a hostname.
 * A leading "www." is dropped since every allowed domain also covers its subdomains.
 */
export function normalizeDomain(input: string): string | null {
  let v = input.trim().toLowerCase();
  if (!v) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(v)) v = `https://${v}`;
  let host: string;
  try {
    host = new URL(v).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  if (host === "localhost") return host;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null;
  return host;
}

/** Whether a request's Origin may send to a store. No allowed domains: any origin. */
export function originAllowed(origin: string | undefined, allowed: string[]): boolean {
  if (allowed.length === 0) return true;
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return allowed.some((d) => host === d || host.endsWith(`.${d}`));
}

// ---- Wire format: what @thriveowners/recorder sends. Keep in step with packages/recorder/src/types.ts. ----

const shortText = (max: number) => z.string().max(max * 4).transform((s) => s.slice(0, max));
const ms = z.number().int().min(0).max(8.64e15);

export const WireEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("page_view"), at: ms, path: shortText(2000), name: shortText(300).optional() }),
  z.object({
    type: z.enum(["click", "rage_click"]),
    at: ms,
    path: shortText(2000),
    target: shortText(300).optional(),
    text: shortText(80).optional(),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
  }),
  z.object({ type: z.literal("scroll"), at: ms, path: shortText(2000), value: z.number().int().min(0).max(100) }),
  z.object({ type: z.literal("form_submit"), at: ms, path: shortText(2000), name: shortText(120).optional(), target: shortText(300).optional() }),
  z.object({
    type: z.literal("custom"),
    at: ms,
    path: shortText(2000),
    name: z.string().trim().min(1).max(80),
    conversion: z.boolean().optional(),
    props: z.record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean(), z.null()])).optional(),
  }),
  z.object({
    type: z.literal("error"),
    at: ms,
    path: shortText(2000),
    name: shortText(300),
    props: z.object({ source: shortText(300).optional(), line: z.number().int().optional() }).optional(),
  }),
]);
export type WireEvent = z.infer<typeof WireEvent>;

export const CollectBody = z.object({
  v: z.literal(1),
  session: z.object({
    id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    visitor_id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    started_at: ms,
    entry_url: z.string().max(4000),
    referrer: z.string().max(2000).optional(),
    language: z.string().max(35).optional(),
    timezone: z.string().max(64).optional(),
    viewport: z.tuple([z.number().int().min(0).max(20000), z.number().int().min(0).max(20000)]).optional(),
  }),
  events: z.array(WireEvent).max(500).default([]),
  /** A slice of the rrweb recording. `events` are rrweb events, kept as sent. */
  recording: z
    .object({
      seq: z.number().int().min(0).max(100000),
      events: z.array(z.object({ timestamp: z.number() }).passthrough()).min(1).max(20000),
    })
    .optional(),
});
export type CollectBody = z.infer<typeof CollectBody>;

// ---- What the server works out from the request ----

export interface Attribution {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  adClickSource: "meta" | "google" | null;
  adClickId: string | null;
}

/** UTM tags and ad click ids from the landing URL. */
export function attribution(entryUrl: string): Attribution {
  let q: URLSearchParams;
  try {
    q = new URL(entryUrl).searchParams;
  } catch {
    q = new URLSearchParams();
  }
  const get = (k: string) => q.get(k)?.slice(0, 200) || null;
  const fbclid = get("fbclid");
  const gclid = get("gclid");
  return {
    utmSource: get("utm_source"),
    utmMedium: get("utm_medium"),
    utmCampaign: get("utm_campaign"),
    utmContent: get("utm_content"),
    utmTerm: get("utm_term"),
    adClickSource: fbclid ? "meta" : gclid ? "google" : null,
    adClickId: fbclid ?? gclid,
  };
}

export interface Device {
  device: "desktop" | "tablet" | "mobile";
  browser: string | null;
  os: string | null;
}

/** A rough read of the User-Agent: enough to filter by phone vs computer. */
export function parseUserAgent(ua: string | undefined): Device {
  const s = ua ?? "";
  const tablet = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(s);
  const mobile = !tablet && /Mobi|iPhone|iPod|Android|Windows Phone/i.test(s);
  const os = /Windows/i.test(s)
    ? "Windows"
    : /iPhone|iPad|iPod/i.test(s)
      ? "iOS"
      : /Android/i.test(s)
        ? "Android"
        : /Mac OS X|Macintosh/i.test(s)
          ? "macOS"
          : /CrOS/i.test(s)
            ? "ChromeOS"
            : /Linux/i.test(s)
              ? "Linux"
              : null;
  const browser = /FBAN|FBAV|FB_IAB/i.test(s)
    ? "Facebook app"
    : /Instagram/i.test(s)
      ? "Instagram app"
      : /Edg\//i.test(s)
        ? "Edge"
        : /OPR\/|Opera/i.test(s)
          ? "Opera"
          : /SamsungBrowser/i.test(s)
            ? "Samsung Internet"
            : /Firefox|FxiOS/i.test(s)
              ? "Firefox"
              : /Chrome|CriOS/i.test(s)
                ? "Chrome"
                : /Safari/i.test(s)
                  ? "Safari"
                  : null;
  return { device: tablet ? "tablet" : mobile ? "mobile" : "desktop", browser, os };
}

/** Country from the edge in front of the API, when it sets one. The IP itself is never stored. */
export function countryFrom(headers: Record<string, string | string[] | undefined>): string | null {
  for (const h of ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country"]) {
    const v = headers[h];
    const c = (Array.isArray(v) ? v[0] : v)?.toUpperCase();
    if (c && /^[A-Z]{2}$/.test(c) && c !== "XX") return c;
  }
  return null;
}

/** How a batch moves a session's counters. */
export interface BatchCounts {
  pageViews: number;
  clicks: number;
  rageClicks: number;
  errors: number;
  conversions: number;
  maxScrollPct: number;
}

export function batchCounts(events: WireEvent[]): BatchCounts {
  const c: BatchCounts = { pageViews: 0, clicks: 0, rageClicks: 0, errors: 0, conversions: 0, maxScrollPct: 0 };
  for (const e of events) {
    if (e.type === "page_view") c.pageViews++;
    else if (e.type === "click") c.clicks++;
    else if (e.type === "rage_click") c.rageClicks++;
    else if (e.type === "error") c.errors++;
    else if (e.type === "custom" && e.conversion) c.conversions++;
    else if (e.type === "scroll") c.maxScrollPct = Math.max(c.maxScrollPct, e.value);
  }
  return c;
}
