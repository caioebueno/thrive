// Copied from thrive-web/src/lib/journal.ts (no shared packages yet). Keep the two in step.
// The owner's journal, as GET /v1/journal sends it. The shapes match thrive-api's src/journal/entry.ts.

export interface Callout {
  value: string;
  label: string;
}

export type Tone = "strong" | "soft" | "plain" | "muted";
export type AdStatus = "running" | "paused" | "in_review" | "rejected" | "ended";

export interface MoneySplit {
  type: "money_split";
  currency: string;
  rows: { label: string; parts: { name: string; amount: number; tone: Tone }[] }[];
  note?: string;
  caption?: string;
}

export interface AdCard {
  type: "ad_card";
  name: string;
  status: AdStatus;
  detail?: string;
  image_url?: string;
  stats: Callout[];
}

export interface AdPreviewMedia {
  image_url?: string;
  video?: { video_url?: string; duration?: string };
}

/** A new ad drawn as it will look, with what it costs and why. */
export interface AdPreview {
  type: "ad_preview";
  page_name: string;
  page_image_url?: string;
  primary_text: string;
  headline: string;
  description?: string;
  cta_label: string;
  domain?: string;
  media:
    | { format: "image" | "video"; main: AdPreviewMedia; vertical?: AdPreviewMedia }
    | { format: "carousel"; cards: (AdPreviewMedia & { headline: string; description?: string })[] }
    | { format: "collection"; cover: AdPreviewMedia; products: (AdPreviewMedia & { name: string; price?: string })[]; product_count: number };
  placements: ("feed" | "stories" | "reels")[];
  details: { label: string; value: string; note?: string }[];
  why: string[];
  note?: string;
}

export type Block =
  | { type: "text"; heading?: string; body?: string; items?: string[] }
  | { type: "note"; text: string }
  | {
      type: "numbers";
      items: { value: string; label: string; change?: { text: string; direction: "up" | "down" | "none"; good: boolean } }[];
      caption?: string;
    }
  | {
      type: "results_by_type";
      rows: { kind: "orders" | "calls" | "messages" | "bookings" | "visits"; label: string; detail?: string; count: number }[];
      caption?: string;
    }
  | { type: "side_by_side"; left: { label: string; rows: Callout[] }; right: { label: string; rows: Callout[] } }
  | {
      type: "bars_by_day";
      days: { label: string; value: number; previous?: number; best?: boolean }[];
      callouts: Callout[];
      legend?: { current: string; previous: string };
      caption?: string;
    }
  | { type: "bars_by_hour"; hours: { hour: number; value: number; tone: "strong" | "soft" | "plain" }[]; callouts: Callout[]; caption?: string }
  | MoneySplit
  | { type: "progress"; currency: string; spent: number; total: number; note?: string; caption?: string }
  | { type: "shares"; rows: { label: string; percent: number }[]; caption?: string }
  | AdCard
  | AdPreview
  | {
      type: "ad_ranking";
      rows: { name: string; image_url?: string; status?: AdStatus; results: number; cost_each?: string }[];
      caption?: string;
    }
  | { type: "timeline"; events: { time: string; text: string }[] }
  | { type: "what_we_did"; items: { title: string; detail?: string }[] };

export type ActionStatus = "waiting" | "approved" | "skipped" | "expired";

export interface JournalAction {
  id: string;
  kind: string;
  urgent: boolean;
  title: string;
  reason: string;
  approve_label: string;
  skip_label: string | null;
  preview: MoneySplit | AdCard | AdPreview | null;
  status: ActionStatus;
  decided_at: string | null;
}

export interface JournalEntry {
  id: string;
  /** YYYY-MM-DD, the business's local date */
  date: string;
  kind: "first_plan" | "daily" | "weekly";
  title: string;
  summary: string;
  for_you: JournalAction[];
  blocks: Block[];
  published_at: string | null;
}

export interface JournalPage {
  entries: JournalEntry[];
  next_before: string | null;
}

/** An entry as the team's review screens get it. */
export interface ReviewEntry extends JournalEntry {
  status: "draft" | "published" | "held";
  plan_run_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  hold_note: string | null;
  created_at: string;
  company: { user_id: string; name: string };
  /** A first plan whose owner is still on Setting up, waiting for it. */
  owner_waiting: boolean;
}

export const KIND_LABEL: Record<JournalEntry["kind"], string> = { first_plan: "First plan", daily: "Daily", weekly: "Weekly" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Fri", "Dec 18" from YYYY-MM-DD. */
export function dayParts(iso: string): { weekday: string; date: string } {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return { weekday: DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!, date: `${MONTHS[m - 1]} ${d}` };
}

/** "2 h", "15 min", "3 days" since an ISO time. */
export function waitingFor(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}
