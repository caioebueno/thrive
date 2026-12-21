import { z } from "zod";
import { STEPS } from "./lib/onboarding.js";

export const StepSchema = z.enum(STEPS);

export const EmailBody = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
});

export const VerifyQuery = z.object({
  token: z.string().min(16),
});

export const PickAssetsBody = z.object({
  adAccountId: z.string().min(1),
  pageId: z.string().min(1),
});

export const BusinessBody = z.object({
  /** Left out after "Find your business": the confirmed name is used. */
  name: z.string().trim().min(1, "Enter your business name").max(120).optional(),
  /** A link, @handle or phone number, or "How do people buy from you?" in their own words. */
  presence: z.string().trim().min(3, "Tell us how people buy from you").max(500, "Keep it under 500 characters"),
});

export const IdentifyBody = z.object({
  name: z.string().trim().min(1, "Enter your business name.").max(120),
  description: z.string().trim().min(2, "Tell us what you sell or offer.").max(120),
  city: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => v || null),
  /** "How do customers find you?": links, @handles or places, in their own words. */
  found_at: z
    .string()
    .trim()
    .max(500, "Keep it under 500 characters")
    .optional()
    .nullable()
    .transform((v) => v || null),
});

export const ConfirmIdentifyBody = z.object({ candidate_id: z.string().min(1).max(16) });

export const LookupParams = z.object({ id: z.string().min(1).max(64) });

export const HintBody = z.object({
  text: z.string().trim().min(1, "Tell us where you sell").max(500, "Keep it under 500 characters"),
});

export const AddPlaceBody = z.object({
  value: z.string().trim().min(3, "Paste a link or phone number").max(500),
});

export const CheckPlacesBody = z.object({
  places: z.array(z.object({ id: z.string().min(1), checked: z.boolean() })).max(100),
});

export const SupportRequestBody = z.object({
  /** no_ad_account and no_facebook_page: "Help me create one" on Connect, and "Get help" on the Missing screens. */
  reason: z.enum(["no_online_presence", "business_not_found", "no_sales_channel", "no_ad_account", "no_facebook_page"]),
  /** Required for every reason but no_online_presence: Thrive calls or texts them. */
  name: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  note: z.string().trim().max(1000).optional(),
});

export const BudgetBody = z.object({
  weekly_amount_cents: z
    .number({ error: "Enter an amount, like 100." })
    .int("Use whole cents.")
    .positive("Enter an amount more than 0."),
});
