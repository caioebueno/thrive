import { describe, expect, it } from "vitest";
import { describeElement, elementText, nextScrollStep, RageClicks, randomId, scrollDepth } from "../src/dom.js";

interface Node {
  tagName: string;
  id: string;
  classList: string[];
  getAttribute(n: string): string | null;
  parentElement: Node | null;
  textContent: string;
  closest(sel: string): Node | null;
}

function el(tag: string, attrs: Record<string, string> = {}, parent: Node | null = null, text = ""): Node {
  const node: Node = {
    tagName: tag.toUpperCase(),
    id: attrs.id ?? "",
    classList: (attrs.class ?? "").split(" ").filter(Boolean),
    getAttribute: (n: string) => attrs[n] ?? null,
    parentElement: parent,
    textContent: text,
    closest: (_sel: string) => (attrs.masked ? node : null),
  };
  return node;
}

describe("describeElement", () => {
  it("stops at an id", () => {
    const body = el("body");
    const hero = el("section", { id: "hero" }, body);
    expect(describeElement(el("a", { class: "btn primary extra" }, hero))).toBe("section#hero > a.btn.primary");
  });
  it("prefers data-thrive-id", () => {
    expect(describeElement(el("button", { "data-thrive-id": "order", id: "x" }))).toBe('[data-thrive-id="order"]');
  });
});

describe("elementText", () => {
  it("cuts and tidies the label", () => {
    expect(elementText(el("a", {}, null, "  Order\n  online  "))).toBe("Order online");
    expect(elementText(el("a", {}, null, "x".repeat(200)))).toHaveLength(80);
  });
  it("says nothing inside masked areas", () => {
    expect(elementText(el("span", { masked: "1" }, null, "secret"))).toBeUndefined();
  });
});

describe("RageClicks", () => {
  it("fires on the third quick click in one spot", () => {
    const r = new RageClicks();
    expect(r.add(0, 10, 10)).toBe(false);
    expect(r.add(200, 12, 11)).toBe(false);
    expect(r.add(400, 11, 10)).toBe(true);
    expect(r.add(500, 11, 10)).toBe(false);
  });
  it("ignores slow or spread-out clicks", () => {
    const r = new RageClicks();
    r.add(0, 0, 0);
    r.add(900, 200, 200);
    expect(r.add(1500, 0, 0)).toBe(false);
  });
});

describe("scroll", () => {
  it("measures depth and steps", () => {
    expect(scrollDepth(0, 800, 600)).toBe(100);
    expect(scrollDepth(400, 800, 1600)).toBe(75);
    expect(nextScrollStep(75, 0)).toBe(75);
    expect(nextScrollStep(80, 75)).toBeNull();
  });
});

it("makes url-safe ids", () => {
  expect(randomId()).toMatch(/^[A-Za-z0-9]{16}$/);
});
