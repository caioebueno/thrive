import { z } from "zod";
import { Proposal, PROPOSAL_FOR_ACTION } from "../proposals/schemas.js";

// A journal entry: what the owner reads each day. The agents write it, the team approves it, the owner's
// journal page draws it. Blocks hold what the page shows, ready to draw: words as written, numbers as display
// text, and plain numbers only where they set a size (a bar's height, a share's width).

const Text = z.string().trim().min(1).max(600);
const Short = z.string().trim().min(1).max(120);
const Value = z.string().trim().min(1).max(40);
const Num = z.number().finite().min(0);

const Change = z.object({
  text: Short,
  /** up or down draws an arrow; none draws the words alone */
  direction: z.enum(["up", "down", "none"]),
  /** Green when the change is good for the owner, grey otherwise. Never red. */
  good: z.boolean(),
});

const Callout = z.object({ value: Value, label: Short });

const MoneyPart = z.object({
  name: Short,
  amount: Num,
  /** strong: dark green, the part that grew. soft: light green. plain: grey. muted: grey with quiet words. */
  tone: z.enum(["strong", "soft", "plain", "muted"]).default("plain"),
});
const MoneyRow = z.object({ label: Short, parts: z.array(MoneyPart).min(1).max(6) });

/** ISO 4217, like USD. Amounts are in whole currency units (dollars, not cents). */
const Currency = z.string().regex(/^[A-Z]{3}$/);

export const MoneySplitBlock = z.object({
  type: z.literal("money_split"),
  currency: Currency,
  rows: z.array(MoneyRow).min(1).max(3),
  /** Shown under the first row, like "Burger money moves to pizza" */
  note: Short.optional(),
  caption: Short.optional(),
});

const AdStatus = z.enum(["running", "paused", "in_review", "rejected", "ended"]);

export const AdCardBlock = z.object({
  type: z.literal("ad_card"),
  name: Short,
  status: AdStatus,
  /** Like "Shown since Dec 2" */
  detail: Short.optional(),
  image_url: z.string().url().startsWith("https://").optional(),
  stats: z.array(Callout).max(3).default([]),
});

const HttpsUrl = z.string().url().startsWith("https://");

/** One picture or video in an ad preview. A missing url draws an empty picture box. */
const PreviewMedia = z.object({
  image_url: HttpsUrl.optional(),
  /** Set for a video: the page shows a play mark and, with video_url, plays it */
  video: z.object({ video_url: HttpsUrl.optional(), duration: z.string().trim().min(1).max(8).optional() }).optional(),
});

/**
 * A new ad drawn as it will look on Instagram and Facebook, with what it costs and why, ready to draw.
 * Built from an Ad proposal by adPreviewFromProposal (src/proposals/preview.ts).
 */
export const AdPreviewBlock = z.object({
  type: z.literal("ad_preview"),
  page_name: Short,
  page_image_url: HttpsUrl.optional(),
  primary_text: z.string().trim().min(1).max(125),
  headline: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(30).optional(),
  /** The button's words, like "Order now" */
  cta_label: z.string().trim().min(1).max(30),
  /** Shown above the headline for a website, like "thrivekitchen.com" */
  domain: z.string().trim().min(1).max(60).optional(),
  media: z.discriminatedUnion("format", [
    z.object({ format: z.literal("image"), main: PreviewMedia, vertical: PreviewMedia.optional() }),
    z.object({ format: z.literal("video"), main: PreviewMedia, vertical: PreviewMedia.optional() }),
    z.object({
      format: z.literal("carousel"),
      cards: z.array(PreviewMedia.extend({ headline: z.string().trim().min(1).max(40), description: z.string().trim().min(1).max(20).optional() })).min(2).max(10),
    }),
    z.object({
      format: z.literal("collection"),
      cover: PreviewMedia,
      /** The first few products; the page draws 3 under the cover */
      products: z.array(PreviewMedia.extend({ name: Short, price: z.string().trim().min(1).max(20).optional() })).min(3).max(6),
      product_count: z.number().int().min(3).max(50),
    }),
  ]),
  /** Where it shows. Stories or reels add a 9:16 frame next to the feed one. */
  placements: z.array(z.enum(["feed", "stories", "reels"])).min(1).max(3),
  /** Who sees it, where a tap goes, each week, what we count, in order */
  details: z.array(z.object({ label: Short, value: Short, note: z.string().trim().min(1).max(200).optional() })).min(1).max(6),
  why: z.array(z.string().trim().min(1).max(300)).max(4).default([]),
  /** Under everything, like "Meta checks every new ad first." */
  note: z.string().trim().min(1).max(200).optional(),
});
export type AdPreviewBlock = z.infer<typeof AdPreviewBlock>;

export const Block = z.discriminatedUnion("type", [
  /** A paragraph, a heading over a paragraph, or a list under a heading. */
  z.object({
    type: z.literal("text"),
    heading: Short.optional(),
    body: Text.optional(),
    items: z.array(Text).min(2).max(6).optional(),
  }).refine((b) => b.body || b.items, { message: "A text block needs body or items." }),
  z.object({ type: z.literal("note"), text: Text }),
  z.object({
    type: z.literal("numbers"),
    items: z.array(z.object({ value: Value, label: Short, change: Change.optional() })).min(2).max(3),
    caption: Short.optional(),
  }),
  z.object({
    type: z.literal("results_by_type"),
    rows: z
      .array(
        z.object({
          kind: z.enum(["orders", "calls", "messages", "bookings", "visits"]),
          label: Short,
          detail: Short.optional(),
          count: z.number().int().min(0),
        }),
      )
      .min(1)
      .max(5),
    caption: Short.optional(),
  }),
  z.object({
    type: z.literal("side_by_side"),
    /** The left one is the old version; the right one, drawn in green, the new. */
    left: z.object({ label: Short, rows: z.array(Callout).min(1).max(4) }),
    right: z.object({ label: Short, rows: z.array(Callout).min(1).max(4) }),
  }),
  z.object({
    type: z.literal("bars_by_day"),
    days: z.array(z.object({ label: z.string().trim().min(1).max(12), value: Num, previous: Num.optional(), best: z.boolean().optional() })).min(2).max(14),
    callouts: z.array(Callout).max(3).default([]),
    /** Legend words when days carry a previous value */
    legend: z.object({ current: Short, previous: Short }).optional(),
    caption: Short.optional(),
  }),
  z.object({
    type: z.literal("bars_by_hour"),
    /** Hours 0 to 23, in order. Usually the hours the ads run. */
    hours: z.array(z.object({ hour: z.number().int().min(0).max(23), value: Num, tone: z.enum(["strong", "soft", "plain"]).default("plain") })).min(3).max(24),
    callouts: z.array(Callout).max(3).default([]),
    caption: Short.optional(),
  }),
  MoneySplitBlock,
  z.object({
    type: z.literal("progress"),
    currency: Currency,
    spent: Num,
    total: Num.positive(),
    /** Like "$26 left for Fri to Sun" */
    note: Short.optional(),
    caption: Short.optional(),
  }),
  z.object({
    type: z.literal("shares"),
    rows: z.array(z.object({ label: Short, percent: z.number().min(0).max(100) })).min(2).max(6),
    caption: Short.optional(),
  }),
  AdCardBlock,
  AdPreviewBlock,
  z.object({
    type: z.literal("ad_ranking"),
    rows: z
      .array(
        z.object({
          name: Short,
          image_url: z.string().url().startsWith("https://").optional(),
          status: AdStatus.optional(),
          results: z.number().int().min(0),
          /** Display text, like "$3.80". Left out when there were no results. */
          cost_each: Value.optional(),
        }),
      )
      .min(2)
      .max(8),
    caption: Short.optional(),
  }),
  z.object({
    type: z.literal("timeline"),
    events: z.array(z.object({ time: z.string().trim().min(1).max(12), text: Short })).min(2).max(10),
  }),
  z.object({
    type: z.literal("what_we_did"),
    items: z.array(z.object({ title: Short, detail: Short.optional() })).min(1).max(6),
  }),
]);

export type Block = z.infer<typeof Block>;

export const ACTION_KINDS = ["new_ad", "budget_move", "pause_ad", "replace_photo", "other"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const ActionInput = z.object({
  kind: z.enum(ACTION_KINDS),
  /** Needs the owner soon (orange mark), like a rejected photo. Otherwise a suggestion (green mark). */
  urgent: z.boolean().default(false),
  title: Short,
  reason: Text,
  approve_label: z.string().trim().min(1).max(24).default("Approve"),
  /** Left out for an urgent action that can't be skipped */
  skip_label: z.string().trim().min(1).max(24).nullable().default("Not now"),
  /** A picture of the change, drawn between the reason and the buttons */
  preview: z.union([MoneySplitBlock, AdCardBlock, AdPreviewBlock]).optional(),
  /** What Approve changes in Meta, for the step that will make the change. Not shown to the owner. */
  change: z.record(z.string(), z.unknown()).default({}),
}).transform((a, ctx) => {
  // change.proposal, when there is one, is the typed proposal (src/proposals/schemas.ts) for the action's kind.
  if (a.change.proposal === undefined) return a;
  const want = PROPOSAL_FOR_ACTION[a.kind as keyof typeof PROPOSAL_FOR_ACTION] as string | undefined;
  const p = Proposal.safeParse(a.change.proposal);
  if (!p.success) {
    for (const i of p.error.issues) ctx.addIssue({ code: "custom", path: ["change", "proposal", ...i.path.map(String)], message: i.message });
    return z.NEVER;
  }
  if (p.data.type !== want) {
    ctx.addIssue({ code: "custom", path: ["change", "proposal", "type"], message: want ? `A ${a.kind} action carries a ${want} proposal.` : `A ${a.kind} action carries no proposal.` });
    return z.NEVER;
  }
  return { ...a, change: { ...a.change, proposal: p.data } };
});
export type ActionInput = z.infer<typeof ActionInput>;

export const JOURNAL_KINDS = ["first_plan", "daily", "weekly"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Not a date.");

export const EntryInput = z.object({
  /** The business's local date the entry is for */
  date: IsoDate,
  kind: z.enum(JOURNAL_KINDS),
  /** The day's point, under about 10 words */
  title: z.string().trim().min(1).max(90),
  summary: z.string().trim().min(1).max(280),
  for_you: z.array(ActionInput).max(3).default([]),
  blocks: z.array(Block).max(8).default([]),
  /** The agent run that wrote it */
  plan_run_id: z.string().min(1).max(40).optional(),
});
export type EntryInput = z.infer<typeof EntryInput>;

export const JournalQuery = z.object({
  before: IsoDate.optional(),
  limit: z.coerce.number().int().min(1).max(30).default(7),
});

export const ActionDecision = z.object({ decision: z.enum(["approve", "skip"]) });
