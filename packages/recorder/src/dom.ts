/** Small DOM helpers, kept apart so they can be tested without a browser. */

/** Elements inside these are never described by their text. */
export const MASK_SELECTOR = "[data-thrive-mask], [data-thrive-block], input, textarea, select, [contenteditable]";

interface ElementLike {
  tagName: string;
  id?: string;
  classList?: { length: number; [i: number]: string } | ArrayLike<string>;
  getAttribute(name: string): string | null;
  parentElement: ElementLike | null;
  closest?(selector: string): unknown;
  textContent?: string | null;
}

const safe = (s: string) => /^[A-Za-z_][\w-]*$/.test(s);

/**
 * A short, readable CSS selector for an element, like "a#order" or "section.hero > button.cta".
 * Prefers data-thrive-id, then id; otherwise tag and up to two classes, at most three levels up.
 */
export function describeElement(el: ElementLike): string {
  const parts: string[] = [];
  let cur: ElementLike | null = el;
  for (let depth = 0; cur && depth < 3; depth++) {
    const tag = cur.tagName.toLowerCase();
    if (tag === "html" || tag === "body") break;
    const tid = cur.getAttribute("data-thrive-id");
    if (tid) {
      parts.unshift(`[data-thrive-id="${tid.slice(0, 60)}"]`);
      break;
    }
    if (cur.id && safe(cur.id)) {
      parts.unshift(`${tag}#${cur.id}`);
      break;
    }
    const classes = Array.from((cur.classList ?? []) as ArrayLike<string>).filter(safe).slice(0, 2);
    parts.unshift(classes.length ? `${tag}.${classes.join(".")}` : tag);
    cur = cur.parentElement;
  }
  return parts.join(" > ").slice(0, 300);
}

/** The element's visible label, cut to 80 characters, or undefined inside masked areas and form fields. */
export function elementText(el: ElementLike): string | undefined {
  if (el.closest?.(MASK_SELECTOR)) return undefined;
  const label = el.getAttribute("aria-label") ?? el.textContent ?? "";
  const t = label.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 80) : undefined;
}

/** The nearest element a person meant to click: a link, button or anything with a click role. */
export function clickTarget<T extends ElementLike>(el: T): T {
  const hit = el.closest?.("a, button, [role=button], [role=link], [data-thrive-id], label, summary") as T | null | undefined;
  return hit ?? el;
}

/** Three clicks within a second, within 30px of each other: a "rage click". */
export class RageClicks {
  private recent: { at: number; x: number; y: number }[] = [];
  constructor(private readonly count = 3, private readonly windowMs = 1000, private readonly radius = 30) {}

  /** Returns true once, on the click that completes a rage click. */
  add(at: number, x: number, y: number): boolean {
    this.recent = this.recent.filter((c) => at - c.at <= this.windowMs && Math.hypot(c.x - x, c.y - y) <= this.radius);
    this.recent.push({ at, x, y });
    if (this.recent.length >= this.count) {
      this.recent = [];
      return true;
    }
    return false;
  }
}

/** Scroll depth steps worth an event. */
export const SCROLL_STEPS = [25, 50, 75, 100] as const;

/** Depth reached, 0 to 100, from the scroll position. Short pages count as fully seen. */
export function scrollDepth(scrollY: number, viewportH: number, pageH: number): number {
  if (pageH <= viewportH) return 100;
  return Math.max(0, Math.min(100, Math.round(((scrollY + viewportH) / pageH) * 100)));
}

/** The highest step at or under `depth` that is above `already`, or null. */
export function nextScrollStep(depth: number, already: number): number | null {
  let hit: number | null = null;
  for (const s of SCROLL_STEPS) if (depth >= s && s > already) hit = s;
  return hit;
}

/** A random id, URL-safe, like "k3J9x0aQ7mZ2pL5c". */
export function randomId(length = 16): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}
