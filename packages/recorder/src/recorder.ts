import { clickTarget, describeElement, elementText, nextScrollStep, RageClicks, randomId, scrollDepth } from "./dom.js";
import type { CollectAnswer, PropValue, RecordingEvent, WireBatch, WireEvent, WireSession } from "./types.js";

// Production thrive-api (Railway environment "prod"). Staging is thrive-api-production-9d3b8036.up.railway.app.
export const DEFAULT_ENDPOINT = "https://thrive-api-prod.up.railway.app";

export interface RecorderOptions {
  /** The data store's public key from the Thrive team area, like "ds_8f2k1m9q4x7w3b5n". */
  storeId: string;
  /** thrive-api's address. Defaults to production. */
  endpoint?: string;
  /** false: only events (page views, clicks, scroll, conversions), no screen recording. Default true. */
  recordScreen?: boolean;
  /** Replace all page text in the screen recording with *. Inputs are always masked. Default false. */
  maskAllText?: boolean;
  /** Skip visitors whose browser sends Do Not Track or Global Privacy Control. Default true. */
  respectDoNotTrack?: boolean;
  /** How often batches are sent, in ms. Default 5000. */
  flushIntervalMs?: number;
  /** Log what the recorder does to the console. */
  debug?: boolean;
}

export interface TrackOptions {
  /** Count this event as a conversion, like an order or a call tap. */
  conversion?: boolean;
}

export interface Recorder {
  /** The visit's id, or null when the recorder isn't running. */
  readonly sessionId: string | null;
  /** Saves a custom event, like track("order_click", { item: "tacos" }, { conversion: true }). */
  track(name: string, props?: Record<string, PropValue>, opts?: TrackOptions): void;
  /** Saves a page view. Called on its own for history changes; call it for routers that don't use the History API. */
  pageView(): void;
  /** Sends what's buffered now. */
  flush(): Promise<void>;
  /** Stops recording and listening, and sends what's left. */
  stop(): void;
}

/** A visit ends after 30 minutes without activity. */
const IDLE_MS = 30 * 60 * 1000;
const MAX_EVENTS_PER_BATCH = 400;
const MAX_RECORDING_PER_BATCH = 3000;
/** sendBeacon and keepalive fetch refuse bodies over 64 KB. */
const BEACON_MAX = 60 * 1024;

interface StoredSession {
  id: string;
  startedAt: number;
  lastActive: number;
  entryUrl: string;
  referrer: string;
  seq: number;
  record: boolean;
}

const NOOP: Recorder = { sessionId: null, track() {}, pageView() {}, flush: async () => {}, stop() {} };

function readJson<T>(storage: Storage | undefined, key: string): T | null {
  try {
    const v = storage?.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: Storage | undefined, key: string, value: unknown): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the visit just won't carry over to the next page.
  }
}

function safeStorage(kind: "localStorage" | "sessionStorage"): Storage | undefined {
  try {
    return window[kind];
  } catch {
    return undefined;
  }
}

/**
 * Starts recording the current page into a Thrive data store. Safe to call on the server (it does nothing there).
 * Each browser tab is its own visit; it carries over page loads in that tab until 30 minutes without activity.
 */
export function createRecorder(options: RecorderOptions): Recorder {
  if (typeof window === "undefined" || typeof document === "undefined") return NOOP;
  const {
    storeId,
    endpoint = DEFAULT_ENDPOINT,
    recordScreen = true,
    maskAllText = false,
    respectDoNotTrack = true,
    flushIntervalMs = 5000,
    debug = false,
  } = options;
  const log = (...a: unknown[]) => debug && console.info("[thrive]", ...a);
  if (!/^ds_[0-9a-z]{16}$/.test(storeId)) {
    console.warn("[thrive] storeId should look like ds_ and 16 letters or digits; recorder not started.");
    return NOOP;
  }
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (respectDoNotTrack && (nav.doNotTrack === "1" || nav.globalPrivacyControl === true)) {
    log("Do Not Track is on; not recording.");
    return NOOP;
  }

  const url = `${endpoint.replace(/\/$/, "")}/v1/collect/${storeId}`;
  const local = safeStorage("localStorage");
  const tab = safeStorage("sessionStorage");
  const visitorKey = "thrive_visitor";
  const sessionKey = `thrive_session_${storeId}`;

  let visitorId = local?.getItem(visitorKey) ?? null;
  if (!visitorId || !/^[A-Za-z0-9_-]{8,64}$/.test(visitorId)) {
    visitorId = randomId();
    try {
      local?.setItem(visitorKey, visitorId);
    } catch {
      // ignore
    }
  }

  const now = Date.now();
  let session = readJson<StoredSession>(tab, sessionKey);
  if (!session || now - session.lastActive > IDLE_MS) {
    session = { id: randomId(), startedAt: now, lastActive: now, entryUrl: location.href, referrer: document.referrer, seq: 0, record: recordScreen };
  }
  if (!recordScreen) session.record = false;
  const save = () => writeJson(tab, sessionKey, session);
  save();

  const wireSession = (): WireSession => ({
    id: session!.id,
    visitor_id: visitorId!,
    started_at: session!.startedAt,
    entry_url: session!.entryUrl,
    ...(session!.referrer ? { referrer: session!.referrer } : {}),
    language: nav.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    viewport: [window.innerWidth, window.innerHeight],
  });

  let events: WireEvent[] = [];
  let frames: RecordingEvent[] = [];
  let stopped = false;
  let sending = false;
  let stopScreen: (() => void) | undefined;
  const path = () => `${location.pathname}${location.search}`.slice(0, 2000);

  const touch = () => {
    session!.lastActive = Date.now();
    save();
  };
  const push = (e: WireEvent) => {
    if (stopped) return;
    events.push(e);
    touch();
    if (events.length >= MAX_EVENTS_PER_BATCH) void flush();
  };

  const takeBatch = (): WireBatch | null => {
    if (!events.length && !frames.length) return null;
    const batch: WireBatch = { v: 1, session: wireSession(), events: events.splice(0, MAX_EVENTS_PER_BATCH) };
    if (frames.length && session!.record) {
      batch.recording = { seq: session!.seq++, events: frames.splice(0, MAX_RECORDING_PER_BATCH) };
      save();
    } else {
      frames = [];
    }
    return batch;
  };

  const halt = (why: string) => {
    log(`stopping: ${why}`);
    stopped = true;
    stopScreen?.();
    teardown();
  };

  const answer = (a: CollectAnswer) => {
    if (!a.record && session!.record) {
      session!.record = false;
      save();
      stopScreen?.();
      stopScreen = undefined;
      frames = [];
      log("screen recording off for this visit");
    }
  };

  async function flush(): Promise<void> {
    if (sending) return;
    const batch = takeBatch();
    if (!batch) return;
    sending = true;
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(batch), credentials: "omit" });
      if (res.ok) answer((await res.json()) as CollectAnswer);
      else if (res.status === 403 || res.status === 404) halt(`server said ${res.status}`);
      else if (res.status >= 500 || res.status === 429) requeue(batch);
      log("sent", batch.events.length, "events", batch.recording?.events.length ?? 0, "frames", res.status);
    } catch {
      requeue(batch);
    } finally {
      sending = false;
    }
  }

  // A failed batch goes back to the front once; buffers are capped so an offline visitor can't fill memory.
  function requeue(batch: WireBatch) {
    events = [...batch.events, ...events].slice(0, MAX_EVENTS_PER_BATCH * 2);
    if (batch.recording) {
      frames = [...batch.recording.events, ...frames].slice(0, MAX_RECORDING_PER_BATCH * 3);
      session!.seq = batch.recording.seq;
      save();
    }
  }

  /** On page hide: send what's left without waiting. Large recording slices that don't fit a beacon are dropped. */
  function beacon() {
    const batch = takeBatch();
    if (!batch) return;
    let body = JSON.stringify(batch);
    if (body.length > BEACON_MAX && batch.recording) {
      delete batch.recording;
      body = JSON.stringify(batch);
    }
    const blob = new Blob([body], { type: "text/plain" });
    if (!navigator.sendBeacon?.(url, blob)) {
      void fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body, keepalive: true, credentials: "omit" }).catch(() => {});
    }
  }

  // ---- Events ----
  let lastPath = "";
  let scrollStep = 0;
  const pageView = () => {
    const p = path();
    if (p === lastPath) return;
    lastPath = p;
    scrollStep = 0;
    push({ type: "page_view", at: Date.now(), path: p, name: document.title.slice(0, 300) || undefined });
  };

  const rage = new RageClicks();
  const onClick = (e: MouseEvent) => {
    if (!(e.target instanceof Element)) return;
    const el = clickTarget(e.target);
    const x = Math.round(e.pageX);
    const y = Math.round(e.pageY);
    const at = Date.now();
    const target = describeElement(el);
    push({ type: "click", at, path: path(), target, text: elementText(el), x, y });
    if (rage.add(at, x, y)) push({ type: "rage_click", at, path: path(), target, x, y });
  };

  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  const onScroll = () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const depth = scrollDepth(window.scrollY, window.innerHeight, document.documentElement.scrollHeight);
      const step = nextScrollStep(depth, scrollStep);
      if (step !== null) {
        scrollStep = step;
        push({ type: "scroll", at: Date.now(), path: path(), value: step });
      }
    }, 250);
  };

  const onSubmit = (e: SubmitEvent) => {
    const form = e.target instanceof HTMLFormElement ? e.target : null;
    if (!form) return;
    push({ type: "form_submit", at: Date.now(), path: path(), name: (form.id || form.getAttribute("name") || undefined)?.slice(0, 120), target: describeElement(form) });
  };

  const onError = (e: ErrorEvent) => {
    push({ type: "error", at: Date.now(), path: path(), name: String(e.message || "Error").slice(0, 300), props: { source: e.filename?.slice(0, 300) || undefined, line: e.lineno || undefined } });
  };
  const onRejection = (e: PromiseRejectionEvent) => {
    const r = e.reason as { message?: unknown } | undefined;
    push({ type: "error", at: Date.now(), path: path(), name: String(r?.message ?? r ?? "Unhandled rejection").slice(0, 300) });
  };

  const onHide = () => {
    if (document.visibilityState === "hidden") beacon();
  };

  // SPA navigation: patch pushState/replaceState so route changes count as page views.
  const origPush = history.pushState;
  const origReplace = history.replaceState;
  history.pushState = function (...args: Parameters<History["pushState"]>) {
    origPush.apply(this, args);
    queueMicrotask(pageView);
  };
  history.replaceState = function (...args: Parameters<History["replaceState"]>) {
    origReplace.apply(this, args);
    queueMicrotask(pageView);
  };

  const opts = { capture: true, passive: true } as const;
  document.addEventListener("click", onClick, opts);
  document.addEventListener("submit", onSubmit, opts);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("popstate", pageView);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", beacon);
  const timer = setInterval(() => void flush(), flushIntervalMs);

  function teardown() {
    clearInterval(timer);
    clearTimeout(scrollTimer);
    document.removeEventListener("click", onClick, opts);
    document.removeEventListener("submit", onSubmit, opts);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("popstate", pageView);
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", beacon);
    if (history.pushState !== origPush) history.pushState = origPush;
    if (history.replaceState !== origReplace) history.replaceState = origReplace;
  }

  pageView();

  // ---- Screen recording (rrweb), loaded only when this visit records ----
  if (session.record) {
    import("rrweb")
      .then(({ record }) => {
        if (stopped || !session!.record) return;
        stopScreen =
          record({
            emit(ev) {
              frames.push(ev as unknown as RecordingEvent);
              if (frames.length >= MAX_RECORDING_PER_BATCH) void flush();
            },
            maskAllInputs: true,
            maskTextSelector: maskAllText ? "*" : "[data-thrive-mask]",
            blockSelector: "[data-thrive-block]",
            sampling: { mousemove: 50, scroll: 150, input: "last" },
            slimDOMOptions: "all",
            recordCanvas: false,
            collectFonts: false,
            inlineImages: false,
          }) ?? undefined;
        log("screen recording on");
      })
      .catch((err) => log("could not load rrweb", err));
  }

  return {
    get sessionId() {
      return stopped ? null : session!.id;
    },
    track(name, props, o) {
      const n = name.trim().slice(0, 80);
      if (!n) return;
      push({ type: "custom", at: Date.now(), path: path(), name: n, ...(o?.conversion ? { conversion: true } : {}), ...(props ? { props } : {}) });
    },
    pageView,
    flush,
    stop() {
      if (stopped) return;
      beacon();
      halt("stop() called");
    },
  };
}
