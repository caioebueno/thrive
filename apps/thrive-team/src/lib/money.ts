// Copied from thrive-web/src/lib/money.ts (no shared packages yet). Keep the two in step.
// Money in the setup screens: amounts are strings while typed and integers in minor units when sent.

/** Locale whose number format people with this currency expect. Others use en-US. */
const LOCALE_OF: Record<string, string> = {
  USD: "en-US",
  CAD: "en-CA",
  AUD: "en-AU",
  NZD: "en-NZ",
  GBP: "en-GB",
  EUR: "de-DE",
  BRL: "pt-BR",
  MXN: "es-MX",
  ARS: "es-AR",
  CLP: "es-CL",
  COP: "es-CO",
  PEN: "es-PE",
  JPY: "ja-JP",
  KRW: "ko-KR",
  INR: "en-IN",
  SEK: "sv-SE",
  NOK: "nb-NO",
  DKK: "da-DK",
  CHF: "de-CH",
  PLN: "pl-PL",
  ZAR: "en-ZA",
};

export interface MoneyFormat {
  currency: string;
  locale: string;
  /** Digits after the decimal separator: 2 for USD, 0 for JPY */
  digits: number;
  decimal: string;
  group: string;
  /** "$", "R$", "￥", "kr" */
  sign: string;
  /** True when the sign goes after the number, as in "100 kr" */
  signAfter: boolean;
  /** "US dollars", for screen readers */
  name: string;
}

export function moneyFormat(currency: string): MoneyFormat {
  const locale = LOCALE_OF[currency] ?? "en-US";
  try {
    const nf = new Intl.NumberFormat(locale, { style: "currency", currency });
    const digits = nf.resolvedOptions().maximumFractionDigits ?? 2;
    const parts = nf.formatToParts(1234567.5);
    const at = (type: string) => parts.findIndex((p) => p.type === type);
    const plain = new Intl.NumberFormat(locale).formatToParts(1234567.5);
    let name = currency;
    try {
      name = new Intl.DisplayNames(["en"], { type: "currency" }).of(currency) ?? currency;
    } catch {
      // older browsers: the code will do
    }
    return {
      currency,
      locale,
      digits,
      decimal: plain.find((p) => p.type === "decimal")?.value ?? ".",
      group: plain.find((p) => p.type === "group")?.value ?? ",",
      sign: parts[at("currency")]?.value ?? currency,
      signAfter: at("currency") > at("integer"),
      name,
    };
  } catch {
    return { currency, locale: "en-US", digits: 2, decimal: ".", group: ",", sign: currency, signAfter: true, name: currency };
  }
}

/** Longest whole part accepted, so amounts stay exact as numbers. */
const MAX_INT_DIGITS = 7;

/**
 * Plain amount ("1250.5", dot decimal, no grouping) from what is in the field.
 * `decimalAt` is the index of the character to treat as the decimal separator, or -1 for none.
 */
function plainFrom(text: string, decimalAt: number, digits: number): string {
  let int = "";
  let frac = "";
  let seenDecimal = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c >= "0" && c <= "9") {
      if (seenDecimal) {
        if (frac.length < digits) frac += c;
      } else if (int.length < MAX_INT_DIGITS) {
        int += c;
      }
    } else if (i === decimalAt) {
      // In zero-decimal currencies (JPY) the digits after it are dropped, not added to the whole part.
      seenDecimal = true;
    }
  }
  int = int.replace(/^0+(?=\d)/, "");
  if (digits === 0) return int;
  if (seenDecimal && !int) int = "0";
  return seenDecimal ? `${int}.${frac}` : int;
}

/** Index of the decimal separator in typed text: the locale's one, or a "." / "," the person just typed when there is none. */
function decimalIndex(text: string, f: MoneyFormat, typedAt: number | null): number {
  const own = text.indexOf(f.decimal);
  if (own >= 0) return own;
  if (typedAt !== null && typedAt >= 0 && (text[typedAt] === "." || text[typedAt] === ",")) return typedAt;
  return -1;
}

/**
 * Pasted text: "$1,250.50", "R$ 1.250,50", "1 250,50 kr". The last "." or "," is the decimal separator
 * when 1 or 2 digits follow it (or up to `digits`); the others are grouping.
 */
export function plainFromPaste(text: string, f: MoneyFormat): string {
  const cleaned = text.replace(/[^\d.,]/g, "");
  const last = Math.max(cleaned.lastIndexOf("."), cleaned.lastIndexOf(","));
  const tail = last >= 0 ? cleaned.length - last - 1 : 0;
  // Three digits after it means grouping ("1,050"); one or two means cents, dropped again for yen.
  const isDecimal = last >= 0 && tail >= 1 && tail <= Math.max(f.digits, 2);
  return plainFrom(cleaned, isDecimal ? last : -1, f.digits);
}

/** "1250.5" → "1,250.5" (en-US) or "1.250,5" (pt-BR). Keeps a trailing separator while typing. */
export function display(plain: string, f: MoneyFormat): string {
  if (!plain) return "";
  const [int = "", frac] = plain.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, f.group);
  return frac === undefined ? grouped : `${grouped}${f.decimal}${frac}`;
}

/** Minor units from a plain amount, with string math: "150.5" → 15050 for 2 digits. */
export function toMinor(plain: string, digits: number): number {
  if (!plain) return 0;
  const [int = "0", frac = ""] = plain.split(".");
  return Number(`${int || "0"}${frac.padEnd(digits, "0").slice(0, digits)}`);
}

/** Plain amount from minor units: 15050 → "150.50", 15000 → "150". */
export function fromMinor(minor: number, digits: number): string {
  if (digits === 0) return String(minor);
  const s = String(minor).padStart(digits + 1, "0");
  const int = s.slice(0, -digits);
  const frac = s.slice(-digits);
  return /^0+$/.test(frac) ? int : `${int}.${frac}`;
}

/** Formatted for messages: "$35", "R$ 35,50", "￥1,050". */
export function formatMoney(minor: number, f: MoneyFormat): string {
  const plain = fromMinor(minor, f.digits);
  const shown = display(plain, f);
  if (f.signAfter) return `${shown} ${f.sign}`;
  return /[A-Za-z]$/.test(f.sign) ? `${f.sign} ${shown}` : `${f.sign}${shown}`;
}

/**
 * Applies one edit to the field: keeps only a valid amount and says where the caret goes,
 * counting digits and the decimal separator before it so it doesn't jump over added grouping.
 */
export function applyEdit(
  raw: string,
  caret: number,
  f: MoneyFormat,
  typedAt: number | null,
): { plain: string; text: string; caret: number } {
  const decAt = decimalIndex(raw, f, typedAt);
  const plain = plainFrom(raw, decAt, f.digits);
  const text = display(plain, f);
  // Significant characters (digits and the decimal separator) before the caret in the raw text.
  let wanted = 0;
  for (let i = 0; i < Math.min(caret, raw.length); i++) {
    const c = raw[i]!;
    if ((c >= "0" && c <= "9") || i === decAt) wanted++;
  }
  // Leading zeros removed from the front shift the count.
  const rawDigits = raw.replace(/\D/g, "");
  const trimmed = rawDigits.length - rawDigits.replace(/^0+(?=\d)/, "").length;
  wanted = Math.max(0, wanted - trimmed);
  let pos = 0;
  let seen = 0;
  while (pos < text.length && seen < wanted) {
    const c = text[pos]!;
    if ((c >= "0" && c <= "9") || c === f.decimal) seen++;
    pos++;
  }
  return { plain, text, caret: pos };
}
