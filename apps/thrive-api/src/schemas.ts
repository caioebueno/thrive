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
  phone: z.string().trim().optional(),
});

export const MissedPlacesBody = z.object({
  notes: z.string().trim().min(1, "Tell us where you sell").max(1000),
});

export const BudgetBody = z.object({
  dailyBudgetCents: z.number().int().min(100, "Minimum is $1 a day"),
  currency: z.string().length(3).default("USD"),
});

export const SupportRequestBody = z.object({
  channel: z.enum(["whatsapp", "sms", "phone", "email"]),
  contact: z.string().trim().min(3),
  note: z.string().trim().max(1000).optional(),
});
