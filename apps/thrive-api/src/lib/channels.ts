import { bareHost, parsePhone } from "./presence.js";

// Sales channels: any place a customer can buy, order, book, ask for a quote, message or call.

export const KINDS = [
  "website",
  "online_ordering",
  "delivery_app",
  "marketplace",
  "booking",
  "social_shop",
  "whatsapp",
  "sms",
  "phone",
  "other",
] as const;
export type Kind = (typeof KINDS)[number];
export type Confidence = "low" | "medium" | "high";

export interface Candidate {
  kind: Kind;
  /** Bold text on "Where you sell", e.g. "DoorDash". */
  name: string;
  /** Right-hand text, e.g. "Delivery". */
  label: string;
  url?: string;
  phone?: string;
  confidence: Confidence;
  /** Where it came from: the owner's own website or input count as proof. */
  origin: "input" | "website" | "search" | "previous";
  /** Kept from an earlier attempt or the owner's choice. */
  checked?: boolean;
}

export const DEFAULT_LABEL: Record<Kind, string> = {
  website: "Website",
  online_ordering: "Online orders",
  delivery_app: "Delivery",
  marketplace: "Marketplace",
  booking: "Bookings",
  social_shop: "Shop",
  whatsapp: "Messages",
  sms: "Texts",
  phone: "Calls",
  other: "Sales",
};

/** Well-known platforms by domain. Anything else is left for the search step to judge. */
const PLATFORMS: [RegExp, Kind, string][] = [
  [/(^|\.)doordash\.com$/, "delivery_app", "DoorDash"],
  [/(^|\.)ubereats\.com$/, "delivery_app", "Uber Eats"],
  [/(^|\.)grubhub\.com$/, "delivery_app", "Grubhub"],
  [/(^|\.)seamless\.com$/, "delivery_app", "Seamless"],
  [/(^|\.)postmates\.com$/, "delivery_app", "Postmates"],
  [/(^|\.)instacart\.com$/, "delivery_app", "Instacart"],
  [/(^|\.)deliveroo\.[a-z.]+$/, "delivery_app", "Deliveroo"],
  [/(^|\.)just-eat\.[a-z.]+$/, "delivery_app", "Just Eat"],
  [/(^|\.)ifood\.com\.br$/, "delivery_app", "iFood"],
  [/(^|\.)rappi\.[a-z.]+$/, "delivery_app", "Rappi"],
  [/(^|\.)glovoapp\.com$/, "delivery_app", "Glovo"],
  [/(^|\.)wolt\.com$/, "delivery_app", "Wolt"],
  [/(^|\.)toasttab\.com$/, "online_ordering", "Toast"],
  [/(^|\.)order\.online$/, "online_ordering", "Online ordering"],
  [/(^|\.)square\.site$/, "online_ordering", "Square Online"],
  [/(^|\.)chownow\.com$/, "online_ordering", "ChowNow"],
  [/(^|\.)slicelife\.com$/, "online_ordering", "Slice"],
  [/(^|\.)menufy\.com$/, "online_ordering", "Menufy"],
  [/(^|\.)myshopify\.com$/, "online_ordering", "Online store"],
  [/(^|\.)ezcater\.com$/, "online_ordering", "ezCater"],
  [/(^|\.)etsy\.com$/, "marketplace", "Etsy"],
  [/(^|\.)amazon\.[a-z.]+$/, "marketplace", "Amazon"],
  [/(^|\.)ebay\.[a-z.]+$/, "marketplace", "eBay"],
  [/(^|\.)mercadolivre\.com\.br$/, "marketplace", "Mercado Livre"],
  [/(^|\.)mercadolibre\.[a-z.]+$/, "marketplace", "Mercado Libre"],
  [/(^|\.)faire\.com$/, "marketplace", "Faire"],
  [/(^|\.)depop\.com$/, "marketplace", "Depop"],
  [/(^|\.)poshmark\.com$/, "marketplace", "Poshmark"],
  [/(^|\.)thumbtack\.com$/, "marketplace", "Thumbtack"],
  [/(^|\.)airbnb\.[a-z.]+$/, "booking", "Airbnb"],
  [/(^|\.)booking\.com$/, "booking", "Booking.com"],
  [/(^|\.)calendly\.com$/, "booking", "Calendly"],
  [/(^|\.)opentable\.[a-z.]+$/, "booking", "OpenTable"],
  [/(^|\.)resy\.com$/, "booking", "Resy"],
  [/(^|\.)exploretock\.com$/, "booking", "Tock"],
  [/(^|\.)sevenrooms\.com$/, "booking", "SevenRooms"],
  [/(^|\.)booksy\.com$/, "booking", "Booksy"],
  [/(^|\.)vagaro\.com$/, "booking", "Vagaro"],
  [/(^|\.)fresha\.com$/, "booking", "Fresha"],
  [/(^|\.)styleseat\.com$/, "booking", "StyleSeat"],
  [/(^|\.)mindbodyonline\.com$/, "booking", "Mindbody"],
  [/(^|\.)acuityscheduling\.com$/, "booking", "Acuity"],
  [/(^|\.)setmore\.com$/, "booking", "Setmore"],
  [/(^|\.)schedulicity\.com$/, "booking", "Schedulicity"],
  [/^shop\.tiktok\.com$/, "social_shop", "TikTok Shop"],
];

/** Social profiles aren't sales channels on their own; they go to the search step as leads. */
const SOCIAL = /(^|\.)(instagram|facebook|tiktok|x|twitter|linkedin|youtube|pinterest)\.com$/;

export function platformFor(url: string): { kind: Kind; name: string } | null {
  try {
    const host = bareHost(new URL(url).hostname);
    for (const [re, kind, name] of PLATFORMS) if (re.test(host)) return { kind, name };
  } catch {
    // not a URL
  }
  return null;
}

export function isSocialProfile(url: string): boolean {
  try {
    return SOCIAL.test(bareHost(new URL(url).hostname));
  } catch {
    return false;
  }
}

/** Reads what a website page says about selling, to label the site itself. */
export function siteLabel(html: string): string {
  const text = html.replace(/<[^>]+>/g, " ").toLowerCase();
  if (/add to (cart|bag)|checkout|order online|order now|shop now|buy now/.test(text)) return "Online orders";
  if (/book (now|online|an appointment)|schedule (an|your) appointment|reserve (a table|now)|make a reservation/.test(text)) {
    return "Bookings";
  }
  if (/(get|request) a (free )?(quote|estimate)/.test(text)) return "Quotes";
  return "Website";
}

export interface SiteFindings {
  places: Candidate[];
  /** Social profiles linked from the site, passed to the search step. */
  socials: string[];
}

/** Finds sales links on the owner's website without AI: platform links, wa.me, tel: and sms:. */
export function extractFromSite(html: string, pageUrl: string): SiteFindings {
  const places: Candidate[] = [];
  const socials = new Set<string>();
  const hrefs = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]!.trim()));

  for (const href of hrefs) {
    const lower = href.toLowerCase();
    if (lower.startsWith("tel:")) {
      const p = parsePhone(decodeURIComponent(href.slice(4)));
      if (p) places.push({ kind: "phone", name: "Phone", label: DEFAULT_LABEL.phone, phone: p.e164, confidence: "high", origin: "website" });
      continue;
    }
    if (lower.startsWith("sms:")) {
      const p = parsePhone(decodeURIComponent(href.slice(4).split("?")[0]!));
      if (p) places.push({ kind: "sms", name: "Text messages", label: DEFAULT_LABEL.sms, phone: p.e164, confidence: "high", origin: "website" });
      continue;
    }
    let abs: URL;
    try {
      abs = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(abs.protocol)) continue;
    const host = bareHost(abs.hostname);
    if (host === "wa.me" || host === "api.whatsapp.com" || host === "whatsapp.com") {
      const num = host === "wa.me" ? abs.pathname.slice(1) : (abs.searchParams.get("phone") ?? "");
      const p = parsePhone(`+${num.replace(/\D/g, "")}`);
      if (p) places.push({ kind: "whatsapp", name: "WhatsApp", label: DEFAULT_LABEL.whatsapp, phone: p.e164, confidence: "high", origin: "website" });
      continue;
    }
    const platform = platformFor(abs.toString());
    if (platform) {
      places.push({
        kind: platform.kind,
        name: platform.name,
        label: DEFAULT_LABEL[platform.kind],
        url: abs.toString(),
        confidence: "high",
        origin: "website",
      });
    } else if (isSocialProfile(abs.toString())) {
      socials.add(abs.toString());
    }
  }
  return { places, socials: [...socials].slice(0, 10) };
}

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/");
}

/** Same place: same phone number, or same site (domain, plus the first path part on shared platforms). */
export function placeKey(c: Pick<Candidate, "kind" | "url" | "phone">): string {
  if (c.phone && !c.url) return `${c.kind}:${c.phone}`;
  if (!c.url) return `${c.kind}:?`;
  try {
    const u = new URL(c.url);
    const host = bareHost(u.hostname);
    return platformFor(c.url) || isSocialProfile(c.url) ? `${host}/${u.pathname.split("/")[1] ?? ""}`.toLowerCase() : host;
  } catch {
    return c.url.toLowerCase();
  }
}

const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

/** Merges candidates for the same place, keeping the most confident one. */
export function dedupe(candidates: Candidate[]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  for (const c of candidates) {
    const key = placeKey(c);
    const prev = byKey.get(key);
    if (!prev || RANK[c.confidence] > RANK[prev.confidence]) {
      byKey.set(key, prev?.checked !== undefined && c.checked === undefined ? { ...c, checked: prev.checked } : c);
    }
  }
  return [...byKey.values()];
}

export function lowerConfidence(c: Confidence, cap: Confidence): Confidence {
  return RANK[c] <= RANK[cap] ? c : cap;
}

/**
 * True when the page or its link names the business: the whole name, or every distinctive word of it.
 * Many delivery pages show nothing to a bot, so the link's own words (".../katzs-delicatessen-new-york") count too.
 */
export function mentionsBusiness(html: string, businessName: string, url?: string): boolean {
  const flat = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’`]|&#x27;|&#39;|&apos;/g, "");
  const name = flat(businessName).trim();
  const text = flat(html.replace(/<[^>]+>/g, " "));
  if (name && text.includes(name)) return true;
  const words = name.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4 && !GENERIC.has(w));
  if (!words.length) return false;
  if (words.every((w) => text.includes(w))) return true;
  if (!url) return false;
  try {
    const path = flat(decodeURIComponent(new URL(url).pathname));
    return words.every((w) => path.includes(w));
  } catch {
    return false;
  }
}

const GENERIC = new Set(["the", "and", "shop", "store", "studio", "company", "services", "service", "group", "house"]);
