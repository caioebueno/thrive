import { z } from "zod";

// What an agent run can propose, one schema per kind. An agent hands these in through a tool whose input_schema is
// made from the same zod schema (see toolInputSchema), and the server parses what comes back with it, so the shape
// the model is asked for and the shape we store never drift apart.
//
// Money is in the minor unit of `currency` (cents for USD), like Business.weeklyBudgetCents and PastAd.spendCents.

const Short = z.string().trim().min(1).max(120);
const Reason = z.string().trim().min(1).max(600);
/** ISO 4217, like USD */
const Currency = z.string().regex(/^[A-Z]{3}$/);
const Cents = z.number().int().min(0);
/** A Meta Graph id: digits only */
const MetaId = z.string().regex(/^\d{1,30}$/, "A Meta id is digits only.");
/** Our Asset id (cuid) */
const AssetId = z.string().trim().min(1).max(60);

// ---------- Ad ----------

export const AD_FORMATS = ["photo", "video", "carousel", "reel"] as const;

/** What the ad is meant to get. Matches the results we count in PastAd. */
export const AD_GOALS = ["sales", "calls", "messages", "sign_ups", "visits"] as const;

/** Meta's call_to_action types we use. The value is what goes to Meta as call_to_action.type. */
export const CALL_TO_ACTIONS = [
  "ORDER_NOW",
  "SHOP_NOW",
  "BOOK_NOW",
  "CALL_NOW",
  "MESSAGE_PAGE",
  "WHATSAPP_MESSAGE",
  "GET_DIRECTIONS",
  "GET_OFFER",
  "LEARN_MORE",
  "SIGN_UP",
  "CONTACT_US",
] as const;

/** Where a tap on the ad goes. */
export const AdDestination = z.discriminatedUnion("type", [
  z.object({ type: z.literal("website"), url: z.string().url().startsWith("https://") }),
  /** E.164, like +15551234567 */
  z.object({ type: z.literal("call"), phone: z.string().regex(/^\+[1-9]\d{6,14}$/) }),
  z.object({ type: z.literal("messages"), app: z.enum(["messenger", "whatsapp", "instagram"]) }),
]);
export type AdDestination = z.infer<typeof AdDestination>;

export const AdAudience = z
  .object({
    /** One line the owner can read, like "People within 3 miles who order dinner online" */
    summary: Short,
    /** Areas around an address or place, each with a radius */
    locations: z
      .array(z.object({ name: Short, latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radius_km: z.number().min(1).max(80) }))
      .min(1)
      .max(10),
    age_min: z.number().int().min(18).max(65).default(18),
    age_max: z.number().int().min(18).max(65).default(65),
  })
  .refine((a) => a.age_min <= a.age_max, { message: "age_min is above age_max.", path: ["age_min"] });

/** A new ad an agent proposes. Enough to make it in Meta once the owner approves. */
export const AdProposal = z
  .object({
    type: z.literal("ad"),
    /** The ad's name in Meta and on the owner's journal, like "Lunch combo, photo" */
    name: Short,
    goal: z.enum(AD_GOALS),
    format: z.enum(AD_FORMATS),
    /** Meta shows about 40 characters before cutting it */
    headline: z.string().trim().min(1).max(40),
    /** The words above the picture. Meta shows about 125 characters before "See more". */
    primary_text: z.string().trim().min(1).max(125),
    /** The line under the headline, when there is one */
    description: z.string().trim().min(1).max(30).optional(),
    call_to_action: z.enum(CALL_TO_ACTIONS),
    destination: AdDestination,
    /** The pictures or videos, in order. A carousel takes 2 to 10, anything else exactly 1. */
    asset_ids: z.array(AssetId).min(1).max(10),
    audience: AdAudience,
    currency: Currency,
    weekly_budget_cents: Cents.positive(),
    /** Why this ad, in the owner's words, 1 to 4 short reasons */
    why: z.array(Reason).min(1).max(4),
  })
  .superRefine((ad, ctx) => {
    const n = ad.asset_ids.length;
    if (ad.format === "carousel" ? n < 2 : n !== 1) {
      ctx.addIssue({ code: "custom", path: ["asset_ids"], message: ad.format === "carousel" ? "A carousel needs 2 to 10 assets." : `A ${ad.format} takes exactly 1 asset.` });
    }
    const fits: Record<AdDestination["type"], readonly (typeof CALL_TO_ACTIONS)[number][]> = {
      website: ["ORDER_NOW", "SHOP_NOW", "BOOK_NOW", "GET_OFFER", "LEARN_MORE", "SIGN_UP", "CONTACT_US", "GET_DIRECTIONS"],
      call: ["CALL_NOW"],
      messages: ["MESSAGE_PAGE", "WHATSAPP_MESSAGE", "CONTACT_US"],
    };
    if (!fits[ad.destination.type].includes(ad.call_to_action)) {
      ctx.addIssue({ code: "custom", path: ["call_to_action"], message: `${ad.call_to_action} doesn't fit a ${ad.destination.type} destination.` });
    }
  });
export type AdProposal = z.infer<typeof AdProposal>;

// ---------- Question ----------

/** How the owner answers. The page draws the matching control. */
export const QuestionAnswer = z.discriminatedUnion("type", [
  z.object({ type: z.literal("yes_no") }),
  z.object({
    type: z.literal("choice"),
    options: z.array(z.object({ value: z.string().trim().min(1).max(40), label: Short })).min(2).max(6),
    /** true lets the owner pick more than one */
    multiple: z.boolean().default(false),
    /** true adds an "Other" box */
    allow_other: z.boolean().default(false),
  }),
  z.object({ type: z.literal("text"), max_length: z.number().int().min(10).max(600).default(280), placeholder: Short.optional() }),
  z.object({ type: z.literal("number"), unit: z.string().trim().min(1).max(20).optional(), min: z.number().optional(), max: z.number().optional() }),
  z.object({ type: z.literal("money"), currency: Currency }),
  z.object({ type: z.literal("asset"), kind: z.enum(["photo", "video", "any"]).default("any") }),
]);
export type QuestionAnswer = z.infer<typeof QuestionAnswer>;

/** Something an agent needs the owner to tell us. */
export const QuestionProposal = z.object({
  type: z.literal("question"),
  /** The question as the owner reads it, like "Do you deliver after 10 PM?" */
  text: z.string().trim().min(1).max(140),
  /** Why we ask, in one sentence, like "So we stop late-night ads if you don't." */
  why: z.string().trim().min(1).max(280),
  answer: QuestionAnswer,
  /** The fact the answer fills, like "delivery_hours", so the next run knows it */
  fact_key: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/).optional(),
  /** true when a plan waits on the answer */
  blocking: z.boolean().default(false),
});
export type QuestionProposal = z.infer<typeof QuestionProposal>;

/** An owner's answer, checked against the question it answers. */
export function parseAnswer(q: QuestionProposal, raw: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const a = q.answer;
  const fail = (error: string) => ({ ok: false as const, error });
  switch (a.type) {
    case "yes_no":
      return typeof raw === "boolean" ? { ok: true, value: raw } : fail("Answer yes or no.");
    case "choice": {
      const picked = Array.isArray(raw) ? raw : [raw];
      if (!picked.length || (!a.multiple && picked.length > 1)) return fail(a.multiple ? "Pick at least one." : "Pick one.");
      const values = new Set(a.options.map((o) => o.value));
      for (const p of picked) {
        if (typeof p !== "string" || !p.trim()) return fail("Pick from the list.");
        if (!values.has(p) && !(a.allow_other && p.trim().length <= 120)) return fail("Pick from the list.");
      }
      return { ok: true, value: a.multiple ? picked.map((p) => (p as string).trim()) : (picked[0] as string).trim() };
    }
    case "text":
      return typeof raw === "string" && raw.trim() && raw.trim().length <= a.max_length ? { ok: true, value: raw.trim() } : fail(`Write up to ${a.max_length} characters.`);
    case "number":
      if (typeof raw !== "number" || !Number.isFinite(raw)) return fail("Enter a number.");
      if ((a.min !== undefined && raw < a.min) || (a.max !== undefined && raw > a.max)) return fail("That number is out of range.");
      return { ok: true, value: raw };
    case "money":
      return Number.isInteger(raw) && (raw as number) >= 0 ? { ok: true, value: { currency: a.currency, cents: raw } } : fail("Enter an amount.");
    case "asset":
      return typeof raw === "string" && raw.trim() ? { ok: true, value: raw.trim() } : fail("Choose a file.");
  }
}

// ---------- Changes to ads already running ----------

/** Move weekly money from one running ad to another. */
export const BudgetMoveProposal = z
  .object({
    type: z.literal("budget_move"),
    from_ad_id: MetaId,
    to_ad_id: MetaId,
    currency: Currency,
    /** How much a week moves */
    weekly_amount_cents: Cents.positive(),
    reason: Reason,
  })
  .refine((m) => m.from_ad_id !== m.to_ad_id, { message: "from_ad_id and to_ad_id are the same ad.", path: ["to_ad_id"] });
export type BudgetMoveProposal = z.infer<typeof BudgetMoveProposal>;

export const PauseAdProposal = z.object({ type: z.literal("pause_ad"), ad_id: MetaId, reason: Reason });
export type PauseAdProposal = z.infer<typeof PauseAdProposal>;

export const ReplacePhotoProposal = z
  .object({
    type: z.literal("replace_photo"),
    ad_id: MetaId,
    /** The picture or video to put in its place */
    asset_id: AssetId,
    reason: Reason,
  });
export type ReplacePhotoProposal = z.infer<typeof ReplacePhotoProposal>;

// ---------- Any proposal ----------

export const Proposal = z.discriminatedUnion("type", [AdProposal, QuestionProposal, BudgetMoveProposal, PauseAdProposal, ReplacePhotoProposal]);
export type Proposal = z.infer<typeof Proposal>;
export type ProposalType = Proposal["type"];

/**
 * The proposal each journal action kind carries in change.proposal. `other` carries none. Questions aren't a journal
 * action yet: an action is approved or skipped, and a question needs an answer.
 */
export const PROPOSAL_FOR_ACTION = {
  new_ad: "ad",
  budget_move: "budget_move",
  pause_ad: "pause_ad",
  replace_photo: "replace_photo",
} as const satisfies Record<string, ProposalType>;

/**
 * A JSON Schema for a tool's input_schema, made from a proposal schema, so a model is asked for exactly what
 * we'll parse. Checks that only zod can run (like "a carousel needs 2 to 10 assets") aren't in it, so always parse
 * the tool input with the zod schema too.
 */
export function toolInputSchema(schema: z.ZodType): { type: "object"; [k: string]: unknown } {
  const { $schema: _drop, ...json } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  if (json.type !== "object") throw new Error("A tool's input_schema must be an object.");
  return json as { type: "object"; [k: string]: unknown };
}
