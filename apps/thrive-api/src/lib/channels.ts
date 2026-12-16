import { bareHost, parsePhone } from "./presence.js";

// Sales channels: any place a customer can buy, order, book, ask for a quote, message or call.

export const KINDS = [
  "website",
  "online_ordering",
  "delivery_app",
  "marketplace",
  "booking",
  "social_shop",
  /** Instagram, Facebook or TikTok profile where customers message to buy. Ads: click-to-message. */
  "social_profile",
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
  social_profile: "Messages",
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

/**
 * Social networks where people buy by sending a message. X, LinkedIn, YouTube and Pinterest aren't,
 * so they're left out.
 */
const SOCIAL: { re: RegExp; name: string; skip: RegExp }[] = [
  {
    re: /^(?:[a-z]{2}\.|m\.)?instagram\.com$|^instagr\.am$/,
    name: "Instagram",
    skip: /^(p|reel|reels|tv|stories|explore|accounts|direct|about|legal|developer|web)$/i,
  },
  {
    re: /^(?:[a-z]{2}-[a-z]{2}\.|m\.|web\.|business\.)?facebook\.com$|^fb\.com$|^fb\.me$/,
    name: "Facebook",
    skip: /^(p|sharer|sharer\.php|share|share\.php|dialog|plugins|tr|login|login\.php|policies|privacy|help|events|groups|watch|marketplace|hashtag|photo|photo\.php|story\.php|permalink\.php|pg)$/i,
  },
  { re: /^(?:m\.|vm\.)?tiktok\.com$/, name: "TikTok", skip: /^(tag|music|discover|video|embed|legal|about|search|t)$/i },
];

/** Link-in-bio pages: a list of the business's links, crawled like the website. */
const LINK_IN_BIO = /(^|\.)(linktr\.ee|beacons\.ai|lnk\.bio|linkin\.bio|bio\.link|taplink\.cc|campsite\.bio|solo\.to|linkpop\.com|hoo\.be|withkoji\.com|msha\.ke|later\.com|tap\.bio|allmylinks\.com|carrd\.co)$/;

export function platformFor(url: string): { kind: Kind; name: string } | null {
  try {
    const host = bareHost(new URL(url).hostname);
    for (const [re, kind, name] of PLATFORMS) if (re.test(host)) return { kind, name };
  } catch {
    // not a URL
  }
  return null;
}

/** An Instagram, Facebook or TikTok profile: the network, the handle and a clean link. Posts and share links aren't profiles. */
export function socialProfile(url: string): { name: string; handle: string; url: string } | null {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = bareHost(u.hostname);
    const net = SOCIAL.find((n) => n.re.test(host));
    if (!net) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    let first = decodeURIComponent(parts[0] ?? "");
    // facebook.com/profile.php?id=123 and facebook.com/pages/Name/123
    if (net.name === "Facebook" && /^profile\.php$/i.test(first)) {
      const id = u.searchParams.get("id");
      return id && /^\d+$/.test(id) ? { name: net.name, handle: id, url: `https://www.facebook.com/profile.php?id=${id}` } : null;
    }
    if (net.name === "Facebook" && /^pages$/i.test(first) && parts[2]) first = parts[2];
    // facebook.com/p/Name-1000123/ is the newer page link
    else if (net.name === "Facebook" && first === "p" && parts[1]) first = decodeURIComponent(parts[1]);
    if (net.name === "TikTok" && !first.startsWith("@")) return null;
    const handle = first.replace(/^@/, "");
    if (!handle || net.skip.test(handle) || !/^[\w.\-]{1,50}$/.test(handle)) return null;
    const base = net.name === "Instagram" ? "https://www.instagram.com/" : net.name === "Facebook" ? "https://www.facebook.com/" : "https://www.tiktok.com/@";
    return { name: net.name, handle: handle.toLowerCase(), url: `${base}${handle}` };
  } catch {
    return null;
  }
}

export function isSocialProfile(url: string): boolean {
  return socialProfile(url) !== null;
}

/** True for hosts that turn away logged-out visitors, so their pages can't be read to check them. */
export function isClosedHost(url: string): boolean {
  try {
    const host = bareHost(new URL(url).hostname);
    return SOCIAL.some((n) => n.re.test(host)) || /(^|\.)(google\.[a-z.]+|goo\.gl|g\.page)$/.test(host);
  } catch {
    return false;
  }
}

export function isLinkInBio(url: string): boolean {
  try {
    return LINK_IN_BIO.test(bareHost(new URL(url).hostname));
  } catch {
    return false;
  }
}

export function socialCandidate(url: string, origin: Candidate["origin"], confidence: Confidence): Candidate | null {
  const p = socialProfile(url);
  return p ? { kind: "social_profile", name: p.name, label: DEFAULT_LABEL.social_profile, url: p.url, confidence, origin } : null;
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
  /** Pages on the same site that likely show how to buy (order, book, contact), to read next. */
  pages: string[];
  /** Link-in-bio pages linked from here, to read next. */
  bios: string[];
}

const MAX_PHONES_PER_PAGE = 3;
/** Files, not pages. */
const ASSET = /\.(jpe?g|png|gif|webp|svg|ico|pdf|css|js|json|xml|webmanifest|zip|mp4)$/i;

/** Paths on the owner's own site worth reading for more sales links. */
const SALES_PATH = /(order|menu|shop|store|buy|book|reserv|appointment|schedule|contact|catering|deliver|pickup|links?)(\b|[-_/.]|$)/i;

/**
 * Finds sales links on a page the business owns (its website or link-in-bio) without AI:
 * platform links, social profiles, wa.me, tel: and sms:.
 */
export function extractFromSite(html: string, pageUrl: string): SiteFindings {
  const places: Candidate[] = [];
  const pages = new Set<string>();
  const bios = new Set<string>();
  let ownHost = "";
  try {
    ownHost = bareHost(new URL(pageUrl).hostname);
  } catch {
    // pageUrl is always a URL; keep going without same-site pages
  }
  const ownIsBio = isLinkInBio(pageUrl);
  // A page with many numbers lists other locations or staff: none of them is clearly this business's.
  const phoneLinks = new Set([...html.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi)].map((m) => m[1]!.replace(/\D/g, "")));
  const takePhones = phoneLinks.size <= MAX_PHONES_PER_PAGE;
  // Links people click, not <link> tags for icons and stylesheets.
  const hrefs = [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]!.trim()));

  for (const href of hrefs) {
    const lower = href.toLowerCase();
    if (lower.startsWith("tel:")) {
      if (!takePhones) continue;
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
    if (/gift-?cards?|egift/i.test(abs.pathname) || ASSET.test(abs.pathname)) continue;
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
      continue;
    }
    const social = socialCandidate(abs.toString(), "website", "high");
    if (social) {
      places.push(social);
      continue;
    }
    if (isLinkInBio(abs.toString())) {
      if (!ownIsBio) bios.add(abs.toString().replace(/#.*$/, ""));
      continue;
    }
    if (host === ownHost && !ownIsBio && SALES_PATH.test(abs.pathname) && !/\.(jpe?g|png|gif|webp|svg|pdf|css|js|ico|xml|zip)$/i.test(abs.pathname)) {
      abs.hash = "";
      pages.add(abs.toString());
    }
  }
  return { places, pages: [...pages].slice(0, 20), bios: [...bios].slice(0, 3) };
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
    const social = socialProfile(c.url);
    if (social) return `${social.name}:${social.handle}`.toLowerCase();
    const host = bareHost(u.hostname);
    // The first part of the path names the store; a language part ("/en/store/...") is skipped.
    const parts = u.pathname.split("/").filter(Boolean);
    if (/^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0] ?? "")) parts.shift();
    if (!platformFor(c.url) && !isLinkInBio(c.url)) return host;
    return `${host}/${parts[0] ?? ""}/${/^(store|business|restaurant|menu|shop|brand|r|venues?)$/i.test(parts[0] ?? "") ? (parts[1] ?? "") : ""}`.toLowerCase();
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
