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
  business: "Your business",
  connect_facebook: "Connect Facebook",
  pick_assets: "Pick ad account and Page",
  budget: "Budget",
  setting_up: "Setting up ads",
  ready: "Done",
};

/** Setup steps in the order owners go through them; ready comes after the last. */
export const STEP_ORDER = ["business", "connect_facebook", "pick_assets", "budget", "setting_up"] as const;

/** Why an owner asked for help, as the setup screens offer it. */
export const HELP_REASON: Record<string, string> = {
  business_not_found: "Business not found",
  no_sales_channel: "No place they sell online",
  no_online_presence: "Not online yet",
  no_ad_account: "No ad account",
  no_facebook_page: "No Facebook Page",
};

/** "Call +1 (407) 555-0132" or "Email sam@x.com", from how they asked to be reached. */
export function reachBy(channel: string, contact: string): string {
  if (channel === "email") return `Email ${contact}`;
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(contact);
  const shown = m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : contact;
  return `${channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "Text" : "Call"} ${shown}`;
}

/** "Just now", "20 min ago", "5 hours ago", "Yesterday", "6 days ago", then the date. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (mins < 2) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return plural(hours, "hour") + " ago";
  const days = Math.round(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  return shortDate(iso);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}
