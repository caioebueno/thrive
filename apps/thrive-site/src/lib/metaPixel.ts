// Meta Pixel "Thrive website", owned by the Thrive App business. Set NEXT_PUBLIC_META_PIXEL_ID to "" to turn it off.
export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "1837458977333403";

type Fbq = (command: "init" | "track" | "trackCustom", event: string, params?: Record<string, unknown>) => void;

declare global {
  interface Window {
    fbq?: Fbq;
  }
}

/** Send a standard Meta event, such as "Lead". Does nothing if the pixel isn't loaded. */
export function trackMeta(event: string, params?: Record<string, unknown>) {
  if (typeof window !== "undefined") window.fbq?.("track", event, params);
}
