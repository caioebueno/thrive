/** Budget amounts are integers in the currency's minor unit (cents for USD, yen for JPY). */

/** Digits after the decimal point for an ISO 4217 code: 2 for USD, 0 for JPY. */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/**
 * Daily minimum to use when Meta doesn't answer: 100 minor units (1.00 USD, 100 JPY).
 * Meta checks again when the ads are created.
 */
export const FALLBACK_MIN_DAILY = 100;

/** Weekly minimum: seven days at Meta's daily minimum. */
export function weeklyMin(minDaily: number): number {
  return minDaily * 7;
}

/** Rounds up to a figure people would type: 1, 2 or 5 times a power of ten. */
export function niceRound(n: number): number {
  if (n <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 5, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

/** The amount filled in the first time, in minor units: about two weeks' minimum spend a week, rounded. */
export function suggestedWeekly(minWeekly: number, currency: string): number {
  const unit = 10 ** minorDigits(currency);
  // Whole units only, so the field never opens with decimals.
  return Math.max(niceRound(minWeekly * 14), Math.ceil(minWeekly / unit) * unit);
}

/** Highest weekly amount accepted, to catch an extra zero or two. In minor units. */
export const MAX_WEEKLY_MINOR = 100_000_000;

/** "$49.00", "¥700" */
export function formatMoney(minor: number, currency: string): string {
  const digits = minorDigits(currency);
  const value = minor / 10 ** digits;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
    }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${currency}`;
  }
}
