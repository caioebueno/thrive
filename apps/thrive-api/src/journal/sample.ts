import { adPreviewFromProposal } from "../proposals/preview.js";
import { type AdMedia, AdProposal } from "../proposals/schemas.js";
import type { EntryInput } from "./entry.js";

// Entries that match the journal design, for tests and for trying the journal page before the agents write one.
// POST one to /v1/team/companies/:id/journal, then publish it, to see it in the owner's journal.

/** "Lunch keeps winning": two For you actions, a chart by hour and a heading with a paragraph. */
export function sampleDaily(date: string): EntryInput {
  return {
    date,
    kind: "daily",
    title: "Lunch keeps winning, and one photo needs you.",
    summary: "Two out of three taps now come at lunch. Late night ads bring almost no one. Meta also rejected the new salad photo.",
    for_you: [
      {
        kind: "replace_photo",
        urgent: true,
        title: "Pick another salad photo",
        reason: "Meta rejected the new one. The old photo keeps running.",
        approve_label: "Pick a photo",
        skip_label: null,
        change: { ad: "salad" },
      },
      {
        kind: "budget_move",
        urgent: false,
        title: "Move $3 a day from late night to lunch",
        reason: "Late night brought 1 person all week. Lunch brings most of your taps.",
        approve_label: "Approve",
        skip_label: "Not now",
        preview: {
          type: "money_split",
          currency: "USD",
          rows: [
            { label: "Now", parts: [{ name: "Lunch", amount: 5, tone: "soft" }, { name: "Dinner", amount: 3, tone: "plain" }, { name: "Late night", amount: 4, tone: "muted" }] },
            { label: "After", parts: [{ name: "Lunch", amount: 8, tone: "strong" }, { name: "Dinner", amount: 3, tone: "plain" }, { name: "Late night", amount: 1, tone: "muted" }] },
          ],
          caption: "Same $12 a day, spent when more people tap",
        },
        change: { from: "late_night", to: "lunch", amount_per_day: 3 },
      },
    ],
    blocks: [
      {
        type: "bars_by_hour",
        hours: [
          [9, 1, "plain"], [10, 5, "plain"], [11, 9, "strong"], [12, 8, "strong"], [13, 6, "strong"], [14, 2, "plain"], [15, 1, "plain"],
          [16, 1, "plain"], [17, 2, "plain"], [18, 4, "soft"], [19, 3, "soft"], [20, 2, "soft"], [21, 0, "plain"], [22, 0, "plain"],
        ].map(([hour, value, tone]) => ({ hour: hour as number, value: value as number, tone: tone as "plain" | "soft" | "strong" })),
        callouts: [
          { value: "68%", label: "of taps at lunch, 11 to 2" },
          { value: "25%", label: "at dinner, 5 to 8" },
          { value: "1 person", label: "late night, all week" },
        ],
        caption: "Taps by hour, last 5 days",
      },
      {
        type: "text",
        heading: "Why lunch works",
        body: "People decide where to eat between 11 and 2, and your lunch photo shows the full plate with the price. Late night taps are rare because most people already ate.",
      },
    ],
  };
}

/** "Good week": a weekly entry with numbers, bars by day, a list and nothing for the owner to do. */
export function sampleWeekly(date: string): EntryInput {
  return {
    date,
    kind: "weekly",
    title: "Good week: 31 people for $2.70 each.",
    summary: "More people tapped than last week, and each one cost 40¢ less. Nothing needs you.",
    for_you: [],
    blocks: [
      {
        type: "bars_by_day",
        days: [
          ["Mon", 3, 3], ["Tue", 4, 3], ["Wed", 5, 4], ["Thu", 4, 3], ["Fri", 7, 4], ["Sat", 5, 4], ["Sun", 3, 3],
        ].map(([label, value, previous]) => ({ label: label as string, value: value as number, previous: previous as number, best: label === "Fri" })),
        callouts: [
          { value: "31 people", label: "was 24 last week" },
          { value: "$2.70 each", label: "was $3.10" },
        ],
        legend: { current: "This week", previous: "Last week" },
        caption: "People who tapped, per day",
      },
      {
        type: "text",
        heading: "What stood out",
        items: [
          "Friday was your best day, with 7 people.",
          "The pizza ad brought most people, now that it gets the burger money.",
          "Tuesday and Thursday were a little slower than last week.",
        ],
      },
      { type: "what_we_did", items: [{ title: "Paused the burger ad", detail: "Done automatically" }, { title: "New photo on the salad ad", detail: "You approved it on Saturday" }] },
    ],
  };
}

/** A sample Ad proposal, in any Meta format: what the planner hands in for a new ad. */
export function sampleAdProposal(format: AdMedia["format"] = "image"): AdProposal {
  const media: Record<AdMedia["format"], AdMedia> = {
    image: { format: "image", image: { asset_id: "sample_lunch" } },
    video: { format: "video", video: { asset_id: "sample_video", thumbnail_asset_id: "sample_lunch" } },
    carousel: {
      format: "carousel",
      optimize_order: true,
      cards: [
        { media: { type: "image", asset_id: "sample_lunch" }, headline: "Burger combo", description: "$12" },
        { media: { type: "image", asset_id: "sample_wrap" }, headline: "Chicken wrap", description: "$11" },
        { media: { type: "image", asset_id: "sample_salad" }, headline: "Harvest salad", description: "$13" },
      ],
    },
    collection: {
      format: "collection",
      cover: { type: "image", asset_id: "sample_lunch" },
      products: ["Burger combo", "Chicken wrap", "Harvest salad", "Kids meal"].map((name, i) => ({
        name,
        asset_id: `sample_p${i}`,
        price: ["$12", "$11", "$13", "$8"][i],
        link_url: "https://thrivekitchen.com/order",
      })),
    },
  };
  return AdProposal.parse({
    type: "ad",
    name: `Lunch combo, ${format}`,
    goal: "sales",
    media: media[format],
    primary_text: "Burger, fries and a drink, ready in 10 minutes. Order ahead and skip the line.",
    headline: "Lunch combo, $12",
    description: "Ready in 10 minutes",
    call_to_action: "ORDER_NOW",
    destination: { type: "website", url: "https://thrivekitchen.com/order" },
    audience: { summary: "People within 3 miles of 412 Main St", locations: [{ name: "Thrive Kitchen", latitude: 40.7128, longitude: -74.006, radius_km: 5 }] },
    currency: "USD",
    weekly_budget_cents: 7000,
    why: ["Your lunch ad in October got orders for $3.80 each, the cheapest of any ad you've run.", "The combo is your top lunch order and has no ad right now."],
  });
}

/** "Your first ad is ready": a first-plan entry whose For you asks the owner to approve a new ad. */
export function sampleFirstPlan(date: string, format: AdMedia["format"] = "image"): EntryInput {
  const ad = sampleAdProposal(format);
  return {
    date,
    kind: "first_plan",
    title: "Your first ad is ready for you to look at",
    summary: "We wrote it from your menu and the ads that brought you orders before. It won't run until you say yes.",
    for_you: [
      {
        kind: "new_ad",
        urgent: true,
        title: "Approve your lunch ad, $70 a week",
        reason: "It shows your lunch combo to people nearby from 11 to 2, when most of your orders come in.",
        approve_label: "Approve",
        skip_label: "Not now",
        preview: adPreviewFromProposal(ad, { pageName: "Thrive Kitchen", assetUrl: () => null, weeklyBudgetCents: 12000 }),
        change: { proposal: ad },
      },
    ],
    blocks: [],
  };
}
