/**
 * What the recorder sends to POST /v1/collect/:storeId. Keep in step with CollectBody in
 * apps/thrive-api/src/lib/sites.ts, which validates it.
 */

export type EventType = "page_view" | "click" | "rage_click" | "scroll" | "form_submit" | "custom" | "error";

export type PropValue = string | number | boolean | null;

export type WireEvent =
  | { type: "page_view"; at: number; path: string; name?: string }
  | { type: "click" | "rage_click"; at: number; path: string; target?: string; text?: string; x?: number; y?: number }
  | { type: "scroll"; at: number; path: string; value: number }
  | { type: "form_submit"; at: number; path: string; name?: string; target?: string }
  | { type: "custom"; at: number; path: string; name: string; conversion?: boolean; props?: Record<string, PropValue> }
  | { type: "error"; at: number; path: string; name: string; props?: { source?: string; line?: number } };

export interface WireSession {
  id: string;
  visitor_id: string;
  started_at: number;
  entry_url: string;
  referrer?: string;
  language?: string;
  timezone?: string;
  viewport?: [number, number];
}

export interface RecordingEvent {
  timestamp: number;
  [k: string]: unknown;
}

export interface WireBatch {
  v: 1;
  session: WireSession;
  events: WireEvent[];
  recording?: { seq: number; events: RecordingEvent[] };
}

export interface CollectAnswer {
  /** false: stop sending recording chunks for this visit (not sampled, or past the size cap). */
  record: boolean;
}
