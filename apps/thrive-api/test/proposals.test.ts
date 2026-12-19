import { describe, expect, it } from "vitest";
import { ActionInput } from "../src/journal/entry.js";
import { AdProposal, adAssetIds, parseAnswer, Proposal, QuestionProposal, toolInputSchema } from "../src/proposals/schemas.js";

const ad = {
  type: "ad",
  name: "Lunch combo, photo",
  goal: "sales",
  media: { format: "image", image: { asset_id: "asset_1" } },
  headline: "Lunch combo, $12",
  primary_text: "Burger, fries and a drink, ready in 10 minutes. Order ahead and skip the line.",
  call_to_action: "ORDER_NOW",
  destination: { type: "website", url: "https://thrivekitchen.com/order" },
  audience: { summary: "People within 3 miles at lunch", locations: [{ name: "Thrive Kitchen", latitude: 40.7, longitude: -74, radius_km: 5 }] },
  currency: "USD",
  weekly_budget_cents: 7000,
  why: ["Lunch orders cost $3.80 each last month, the cheapest of any ad."],
};

describe("ad proposals", () => {
  it("takes a full ad and fills audience ages", () => {
    const p = AdProposal.parse(ad);
    expect(p.audience).toMatchObject({ age_min: 18, age_max: 65 });
  });

  it("takes every Meta format", () => {
    const card = (i: number) => ({ media: { type: "image", asset_id: `a${i}` }, headline: `Card ${i}` });
    const ok = (media: object) => AdProposal.safeParse({ ...ad, media }).success;
    expect(ok({ format: "video", video: { asset_id: "v1", vertical_asset_id: "v1_916", thumbnail_asset_id: "t1" } })).toBe(true);
    expect(ok({ format: "carousel", cards: [card(1), card(2), { media: { type: "video", asset_id: "v" }, headline: "Watch" }] })).toBe(true);
    expect(ok({ format: "carousel", cards: [card(1)] })).toBe(false);
    expect(ok({ format: "carousel", cards: Array.from({ length: 11 }, (_, i) => card(i)) })).toBe(false);
    const product = (i: number) => ({ name: `Pizza ${i}`, asset_id: `p${i}`, price: "$14", link_url: "https://thrivekitchen.com/p" });
    expect(ok({ format: "collection", cover: { type: "video", asset_id: "v" }, products: [1, 2, 3, 4].map(product) })).toBe(true);
    expect(ok({ format: "collection", cover: { type: "image", asset_id: "c" }, products: [1, 2, 3].map(product) })).toBe(false);
    expect(ok({ format: "reel", image: { asset_id: "a" } })).toBe(false);
    expect(AdProposal.parse(ad).placements).toEqual(["feed", "stories", "reels"]);
  });

  it("lists every asset an ad uses", () => {
    expect(adAssetIds({ format: "video", video: { asset_id: "v", vertical_asset_id: "v9", thumbnail_asset_id: "t" } })).toEqual(["v", "v9", "t"]);
    const c = AdProposal.parse({ ...ad, media: { format: "collection", cover: { type: "image", asset_id: "c" }, products: [1, 2, 3, 4].map((i) => ({ name: `P${i}`, asset_id: `p${i}`, link_url: "https://x.com" })) } });
    expect(adAssetIds(c.media)).toEqual(["c", "p1", "p2", "p3", "p4"]);
  });

  it("only links a collection to a website", () => {
    const media = { format: "collection", cover: { type: "image", asset_id: "c" }, products: [1, 2, 3, 4].map((i) => ({ name: `P${i}`, asset_id: `p${i}`, link_url: "https://x.com" })) };
    expect(AdProposal.safeParse({ ...ad, media, call_to_action: "CALL_NOW", destination: { type: "call", phone: "+15551234567" } }).success).toBe(false);
  });

  it("checks the button against where it goes", () => {
    const r = AdProposal.safeParse({ ...ad, call_to_action: "CALL_NOW" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["call_to_action"]);
    expect(AdProposal.safeParse({ ...ad, call_to_action: "CALL_NOW", destination: { type: "call", phone: "+15551234567" } }).success).toBe(true);
  });

  it("holds Meta's length limits", () => {
    expect(AdProposal.safeParse({ ...ad, headline: "x".repeat(41) }).success).toBe(false);
    expect(AdProposal.safeParse({ ...ad, primary_text: "x".repeat(126) }).success).toBe(false);
  });
});

describe("question proposals", () => {
  const q = (answer: object) => QuestionProposal.parse({ type: "question", text: "Do you deliver after 10 PM?", why: "So we stop late ads if you don't.", answer });

  it("checks answers against the question", () => {
    expect(parseAnswer(q({ type: "yes_no" }), true)).toEqual({ ok: true, value: true });
    expect(parseAnswer(q({ type: "yes_no" }), "yes").ok).toBe(false);

    const choice = q({ type: "choice", options: [{ value: "uber", label: "Uber Eats" }, { value: "dd", label: "DoorDash" }] });
    expect(parseAnswer(choice, "uber")).toEqual({ ok: true, value: "uber" });
    expect(parseAnswer(choice, ["uber", "dd"]).ok).toBe(false);
    expect(parseAnswer(choice, "grubhub").ok).toBe(false);
    const many = q({ type: "choice", multiple: true, allow_other: true, options: [{ value: "uber", label: "Uber Eats" }, { value: "dd", label: "DoorDash" }] });
    expect(parseAnswer(many, ["uber", "Grubhub"])).toEqual({ ok: true, value: ["uber", "Grubhub"] });

    expect(parseAnswer(q({ type: "number", min: 0, max: 24 }), 25).ok).toBe(false);
    expect(parseAnswer(q({ type: "money", currency: "USD" }), 1500)).toEqual({ ok: true, value: { currency: "USD", cents: 1500 } });
    expect(parseAnswer(q({ type: "text", max_length: 10 }), "a".repeat(11)).ok).toBe(false);
  });
});

describe("proposals in journal actions", () => {
  const action = { kind: "new_ad", title: "Approve your first ad", reason: "It's ready." };

  it("parses change.proposal for the action's kind", () => {
    const a = ActionInput.parse({ ...action, change: { plan_run_id: "run_1", proposal: ad } });
    expect(a.change.proposal).toMatchObject({ type: "ad", audience: { age_min: 18 } });
    expect(a.change.plan_run_id).toBe("run_1");
  });

  it("refuses a proposal of the wrong kind or shape", () => {
    expect(ActionInput.safeParse({ ...action, kind: "pause_ad", change: { proposal: ad } }).success).toBe(false);
    expect(ActionInput.safeParse({ ...action, kind: "other", change: { proposal: ad } }).success).toBe(false);
    const bad = ActionInput.safeParse({ ...action, change: { proposal: { ...ad, headline: "" } } });
    expect(bad.error?.issues[0]?.path).toEqual(["change", "proposal", "headline"]);
  });

  it("still takes actions without a proposal", () => {
    expect(ActionInput.safeParse({ ...action, change: { plan: {} } }).success).toBe(true);
  });
});

describe("tool schemas", () => {
  it("makes an object input_schema a model can fill", () => {
    const s = toolInputSchema(AdProposal) as { type: string; required: string[]; properties: Record<string, { enum?: string[] }> };
    expect(s.type).toBe("object");
    expect(s).not.toHaveProperty("$schema");
    expect(s.required).toContain("headline");
    expect(s.properties.call_to_action?.enum).toContain("ORDER_NOW");
    expect(() => toolInputSchema(QuestionProposal)).not.toThrow();
    expect(Proposal.options).toHaveLength(5);
  });
});

describe("ad previews", () => {
  it("draws every format, with the details in plain words", async () => {
    const { adPreviewFromProposal } = await import("../src/proposals/preview.js");
    const { sampleAdProposal } = await import("../src/journal/sample.js");
    const urls: Record<string, string> = { sample_lunch: "https://cdn.example.com/lunch.jpg", sample_video: "https://cdn.example.com/lunch.mp4" };
    const ctx = { pageName: "Thrive Kitchen", assetUrl: (id: string) => urls[id], weeklyBudgetCents: 12000 };

    const image = adPreviewFromProposal(sampleAdProposal("image"), ctx);
    expect(image).toMatchObject({ type: "ad_preview", cta_label: "Order now", domain: "thrivekitchen.com", media: { format: "image", main: { image_url: urls.sample_lunch } } });
    expect(image.details.map((d) => [d.label, d.value])).toEqual([
      ["Who sees it", "People within 3 miles of 412 Main St, ages 18 to 65+"],
      ["When they tap Order now", "Your page opens: thrivekitchen.com/order"],
      ["Each week", "$70, about $10 a day"],
      ["What we'll count", "Orders from the ad"],
      ["Shows in", "Feed, Stories and Reels on Instagram and Facebook"],
    ]);
    expect(image.details[2]!.note).toContain("$120 weekly budget");

    expect(adPreviewFromProposal(sampleAdProposal("video"), ctx).media).toEqual({ format: "video", main: { image_url: urls.sample_lunch, video: { video_url: urls.sample_video } } });
    const carousel = adPreviewFromProposal(sampleAdProposal("carousel"), ctx).media;
    expect(carousel.format === "carousel" && carousel.cards.map((c) => c.headline)).toEqual(["Burger combo", "Chicken wrap", "Harvest salad"]);
    const collection = adPreviewFromProposal(sampleAdProposal("collection"), ctx);
    expect(collection.media).toMatchObject({ format: "collection", product_count: 4 });
    expect(collection.details[1]!.label).toBe("When they tap a product");
  });

  it("leaves out urls that aren't https", async () => {
    const { adPreviewFromProposal } = await import("../src/proposals/preview.js");
    const { sampleAdProposal } = await import("../src/journal/sample.js");
    const p = adPreviewFromProposal(sampleAdProposal("image"), { pageName: "T", assetUrl: () => "http://plain.example.com/a.jpg" });
    expect(p.media).toEqual({ format: "image", main: {} });
    expect(p.details[2]!.note).toBe("We never spend more than this.");
  });

  it("makes a first-plan entry the journal takes", async () => {
    const { EntryInput } = await import("../src/journal/entry.js");
    const { sampleFirstPlan } = await import("../src/journal/sample.js");
    for (const f of ["image", "video", "carousel", "collection"] as const) {
      const e = EntryInput.parse(sampleFirstPlan("2026-12-19", f));
      expect(e.for_you[0]!.preview).toMatchObject({ type: "ad_preview", media: { format: f } });
      expect(e.for_you[0]!.change.proposal).toMatchObject({ type: "ad" });
    }
  });
});
