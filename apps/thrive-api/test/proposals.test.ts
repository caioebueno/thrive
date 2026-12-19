import { describe, expect, it } from "vitest";
import { ActionInput } from "../src/journal/entry.js";
import { AdProposal, parseAnswer, Proposal, QuestionProposal, toolInputSchema } from "../src/proposals/schemas.js";

const ad = {
  type: "ad",
  name: "Lunch combo, photo",
  goal: "sales",
  format: "photo",
  headline: "Lunch combo, $12",
  primary_text: "Burger, fries and a drink, ready in 10 minutes. Order ahead and skip the line.",
  call_to_action: "ORDER_NOW",
  destination: { type: "website", url: "https://thrivekitchen.com/order" },
  asset_ids: ["asset_1"],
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

  it("checks assets against the format", () => {
    expect(AdProposal.safeParse({ ...ad, format: "carousel" }).success).toBe(false);
    expect(AdProposal.safeParse({ ...ad, format: "carousel", asset_ids: ["a", "b"] }).success).toBe(true);
    expect(AdProposal.safeParse({ ...ad, asset_ids: ["a", "b"] }).success).toBe(false);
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
