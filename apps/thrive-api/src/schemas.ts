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
  name: z.string().trim().min(1, "Enter your business name").max(120),
  presence: z.string().trim().min(3, "Enter a website, @handle or phone number").max(300),
});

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
  reason: z.enum(["no_online_presence"]),
  note: z.string().trim().max(1000).optional(),
});

export const BudgetBody = z.object({
  weekly_amount_cents: z
    .number({ error: "Enter an amount, like 100." })
    .int("Use whole cents.")
    .positive("Enter an amount more than 0."),
});
