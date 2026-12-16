import { parsePhoneNumberFromString } from "libphonenumber-js";

/** What the owner typed in "How do people find you online?", sorted into what we can use. */
export type Presence =
  | { type: "url"; url: string; host: string }
  | { type: "phone"; e164: string; display: string }
  | { type: "handle"; handle: string }
  | { type: "text"; text: string };

/** Phone numbers without a country code are read as US numbers. */
const DEFAULT_COUNTRY = "US";

export function parsePhone(value: string): { e164: string; display: string } | null {
  const digits = value.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length < 7) return null;
  const p = parsePhoneNumberFromString(value, DEFAULT_COUNTRY);
  if (!p?.isValid()) return null;
  return { e164: p.number, display: p.country === DEFAULT_COUNTRY ? p.formatNational() : p.formatInternational() };
}

export function parseUrl(value: string): { url: string; host: string } | null {
  const v = value.trim();
  if (/\s/.test(v) || !/\.[a-z]{2,}/i.test(v)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
    u.hash = "";
    return { url: u.toString(), host: bareHost(u.hostname) };
  } catch {
    return null;
  }
}

export function bareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

export function normalizePresence(raw: string): Presence {
  const v = raw.trim();
  const handle = /^@([\w.]{2,30})$/.exec(v);
  if (handle) return { type: "handle", handle: handle[1]! };
  const url = parseUrl(v);
  if (url) {
    const social = /^(?:instagram|tiktok|facebook)\.com$/.exec(url.host);
    const path = new URL(url.url).pathname.split("/").filter(Boolean)[0];
    if (social && path) return { type: "handle", handle: path.replace(/^@/, "") };
    return { type: "url", ...url };
  }
  const phone = parsePhone(v);
  if (phone) return { type: "phone", ...phone };
  return { type: "text", text: v };
}
