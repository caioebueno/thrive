"use client";

import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { createRecorder, type Recorder, type RecorderOptions, type TrackOptions } from "./recorder.js";
import type { PropValue } from "./types.js";

export interface ThriveRecorderProps extends RecorderOptions {
  /** false: don't record, for example until the visitor accepts cookies. Turning it off stops the recorder. Default true. */
  enabled?: boolean;
  children?: ReactNode;
}

interface ThriveContextValue {
  track(name: string, props?: Record<string, PropValue>, opts?: TrackOptions): void;
  pageView(): void;
  /** The visit's id, or null before the recorder starts or when it's off. */
  sessionId(): string | null;
}

const NOOP: ThriveContextValue = { track() {}, pageView() {}, sessionId: () => null };
const ThriveContext = createContext<ThriveContextValue>(NOOP);

/**
 * Records the site into a Thrive data store. Put it once near the root, around the app:
 *
 *   <ThriveRecorder storeId="ds_8f2k1m9q4x7w3b5n">
 *     <App />
 *   </ThriveRecorder>
 *
 * Children can call useThrive().track("order_click", {}, { conversion: true }).
 */
export function ThriveRecorder({ enabled = true, children, ...options }: ThriveRecorderProps) {
  const ref = useRef<Recorder | null>(null);
  const { storeId, endpoint, recordScreen, maskAllText, respectDoNotTrack, flushIntervalMs, debug } = options;

  useEffect(() => {
    if (!enabled) return;
    const r = createRecorder({ storeId, endpoint, recordScreen, maskAllText, respectDoNotTrack, flushIntervalMs, debug });
    ref.current = r;
    return () => {
      r.stop();
      if (ref.current === r) ref.current = null;
    };
  }, [enabled, storeId, endpoint, recordScreen, maskAllText, respectDoNotTrack, flushIntervalMs, debug]);

  const value = useMemo<ThriveContextValue>(
    () => ({
      track: (name, props, opts) => ref.current?.track(name, props, opts),
      pageView: () => ref.current?.pageView(),
      sessionId: () => ref.current?.sessionId ?? null,
    }),
    [],
  );
  return <ThriveContext.Provider value={value}>{children}</ThriveContext.Provider>;
}

/** Custom events from anywhere under <ThriveRecorder>. Does nothing when there is no recorder. */
export function useThrive(): ThriveContextValue {
  return useContext(ThriveContext);
}

/**
 * Saves a custom event when the element is clicked, e.g. <TrackClick name="call_tap" conversion><a href="tel:...">Call</a></TrackClick>.
 * Renders no element of its own; it listens on a wrapping span with display: contents.
 */
export function TrackClick({ name, props, conversion, children }: { name: string; props?: Record<string, PropValue>; conversion?: boolean; children: ReactNode }) {
  const { track } = useThrive();
  return (
    <span style={{ display: "contents" }} onClickCapture={() => track(name, props, conversion ? { conversion } : undefined)}>
      {children}
    </span>
  );
}

export type { RecorderOptions, TrackOptions, PropValue };
