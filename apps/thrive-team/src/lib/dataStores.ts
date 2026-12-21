/** Data stores and visits, as /v1/team/data-stores answers them. */

export interface DataStore {
  id: string;
  /** Public key the customer's site sends with, like ds_8f2k1m9q4x7w3b5n */
  key: string;
  name: string;
  business: { id: string; name: string | null } | null;
  allowed_domains: string[];
  status: "active" | "paused";
  /** Share of visits with a screen recording, 0 to 100 */
  sample_rate: number;
  created_by: string;
  created_at: string;
  /** Only in the list */
  sessions_7d?: number;
  last_seen_at?: string | null;
}

export interface SiteVisit {
  id: string;
  visitor_id: string;
  started_at: string;
  last_seen_at: string;
  duration_s: number;
  entry_url: string;
  referrer: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null };
  ad_click: { source: "meta" | "google"; id: string } | null;
  device: "desktop" | "tablet" | "mobile";
  browser: string | null;
  os: string | null;
  viewport: [number, number] | null;
  language: string | null;
  timezone: string | null;
  country: string | null;
  page_views: number;
  clicks: number;
  rage_clicks: number;
  errors: number;
  max_scroll_pct: number;
  conversions: number;
  recorded: boolean;
  recording_bytes: number;
}

export interface SiteEvent {
  type: "page_view" | "click" | "rage_click" | "scroll" | "form_submit" | "custom" | "error";
  at: string;
  path: string;
  name: string | null;
  target: string | null;
  text: string | null;
  x: number | null;
  y: number | null;
  value: number | null;
  conversion: boolean;
  props: Record<string, unknown> | null;
}

export const SAMPLE_OPTIONS = [
  { value: 100, label: "Every visit" },
  { value: 50, label: "Half of visits" },
  { value: 25, label: "1 in 4 visits" },
  { value: 10, label: "1 in 10 visits" },
  { value: 0, label: "None (events only)" },
];

export function sampleLabel(rate: number): string {
  return SAMPLE_OPTIONS.find((o) => o.value === rate)?.label ?? `${rate}% of visits`;
}

/** "4m 05s", "52s", "1h 02m" */
export function duration(s: number): string {
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** Where the visit came from, in a few words: "Meta ad · lunch", "google / cpc", "facebook.com", "Direct". */
export function source(v: SiteVisit): string {
  if (v.ad_click) return [v.ad_click.source === "meta" ? "Meta ad" : "Google ad", v.utm.campaign].filter(Boolean).join(" · ");
  if (v.utm.source) return [v.utm.source, v.utm.medium].filter(Boolean).join(" / ");
  if (v.referrer) {
    try {
      return new URL(v.referrer).hostname.replace(/^www\./, "");
    } catch {
      return v.referrer;
    }
  }
  return "Direct";
}

/** The code a customer site needs, for the install box. */
export function snippet(key: string): string {
  return `npm install @thriveowners/recorder

// In the root layout (Next.js: app/layout.tsx, inside <body>)
import { ThriveRecorder } from "@thriveowners/recorder/react";

<ThriveRecorder storeId="${key}">
  {children}
</ThriveRecorder>

// Mark what counts as a conversion
import { useThrive } from "@thriveowners/recorder/react";
const { track } = useThrive();
track("order_click", { item: "tacos" }, { conversion: true });`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
