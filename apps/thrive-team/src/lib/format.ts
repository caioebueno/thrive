const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dayYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const dayTime = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "Dec 16", with the year when it isn't this year. */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.getFullYear() === new Date().getFullYear() ? day.format(d) : dayYear.format(d);
}

export function dateTime(iso: string | null | undefined): string {
  return iso ? dayTime.format(new Date(iso)) : "—";
}

export function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export function usd(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(amount);
}

/** The owner's onboarding step, in the words the setup screens use. */
export const STEP: Record<string, string> = {
  connect_facebook: "Connect Facebook",
  pick_assets: "Pick page",
  business: "Where you sell",
  budget: "Budget",
  setting_up: "Setting up",
  ready: "Done",
};

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}
