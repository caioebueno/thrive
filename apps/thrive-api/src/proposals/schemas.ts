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

/** Meta's ad formats. Stories and Reels aren't formats: they're placements an image or video ad runs in. */
export const AD_FORMATS = ["image", "video", "carousel", "collection"] as const;

/** Where on Facebook and Instagram the ad shows. Feed takes 1:1 or 4:5; stories and reels take 9:16. */
export const AD_PLACEMENTS = ["feed", "stories", "reels"] as const;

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

const Url = z.string().url().startsWith("https://");

/**
 * The picture or video for one spot in an ad. `vertical_asset_id` is a 9:16 cut for stories and reels; without one
 * Meta crops the main asset to fit.
 */
const ImageMedia = z.object({ type: z.literal("image"), asset_id: AssetId, vertical_asset_id: AssetId.optional() });
const VideoMedia = z.object({
  type: z.literal("video"),
  asset_id: AssetId,
  vertical_asset_id: AssetId.optional(),
  /** The still shown before it plays; Meta picks a frame when left out */
  thumbnail_asset_id: AssetId.optional(),
});
const CardMedia = z.discriminatedUnion("type", [
  z.object({ type: z.literal("image"), asset_id: AssetId }),
  z.object({ type: z.literal("video"), asset_id: AssetId, thumbnail_asset_id: AssetId.optional() }),
]);

/** What the ad shows, one shape per Meta ad format. */
export const AdMedia = z.discriminatedUnion("format", [
  /** One picture */
  z.object({ format: z.literal("image"), image: ImageMedia.omit({ type: true }) }),
  /** One video */
  z.object({ format: z.literal("video"), video: VideoMedia.omit({ type: true }) }),
  /** 2 to 10 cards people swipe through, each with its own picture or video, words and link */
  z.object({
    format: z.literal("carousel"),
    cards: z
      .array(
        z.object({
          media: CardMedia,
          headline: z.string().trim().min(1).max(40),
          description: z.string().trim().min(1).max(20).optional(),
          /** Where a tap on this card goes; the ad's destination when left out */
          link_url: Url.optional(),
        }),
      )
      .min(2)
      .max(10),
    /** true lets Meta put the best card first */
    optimize_order: z.boolean().default(true),
  }),
  /** A cover picture or video with products under it; a tap opens a full-screen page of the products */
  z.object({
    format: z.literal("collection"),
    cover: CardMedia,
    products: z
      .array(z.object({ name: Short, asset_id: AssetId, price: z.string().trim().min(1).max(20).optional(), link_url: Url }))
      .min(4)
      .max(50),
  }),
]);
export type AdMedia = z.infer<typeof AdMedia>;

/** A new ad an agent proposes. Enough to make it in Meta once the owner approves. */
export const AdProposal = z
  .object({
    type: z.literal("ad"),
    /** The ad's name in Meta and on the owner's journal, like "Lunch combo, photo" */
    name: Short,
    goal: z.enum(AD_GOALS),
    media: AdMedia,
    placements: z.array(z.enum(AD_PLACEMENTS)).min(1).max(3).default(["feed", "stories", "reels"]),
    /** The words above the picture. Meta shows about 125 characters before "See more". */
    primary_text: z.string().trim().min(1).max(125),
    /** Under the picture. For a carousel each card has its own; this one is the fallback. Meta cuts at about 40. */
    headline: z.string().trim().min(1).max(40),
    /** The line under the headline, when there is one */
    description: z.string().trim().min(1).max(30).optional(),
    call_to_action: z.enum(CALL_TO_ACTIONS),
    destination: AdDestination,
    audience: AdAudience,
    currency: Currency,
    weekly_budget_cents: Cents.positive(),
    /** Why this ad, in the owner's words, 1 to 4 short reasons */
    why: z.array(Reason).min(1).max(4),
  })
  .superRefine((ad, ctx) => {
    if (ad.media.format === "collection" && ad.destination.type !== "website") {
      ctx.addIssue({ code: "custom", path: ["destination"], message: "A collection's products link to a website." });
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

/** Every asset an ad uses, in order, so the step that makes it in Meta can upload them. */
export function adAssetIds(m: AdMedia): string[] {
  const one = (x: { asset_id: string; vertical_asset_id?: string; thumbnail_asset_id?: string }) =>
    [x.asset_id, x.vertical_asset_id, x.thumbnail_asset_id].filter((v): v is string => !!v);
  switch (m.format) {
    case "image":
      return one(m.image);
    case "video":
      return one(m.video);
    case "carousel":
      return m.cards.flatMap((c) => one(c.media));
    case "collection":
      return [...one(m.cover), ...m.products.map((p) => p.asset_id)];
  }
}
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
