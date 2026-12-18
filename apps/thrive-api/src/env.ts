import { z } from "zod";
import { ApiError } from "./lib/errors.js";

// Third-party keys are optional so the server can boot before they exist.
// Features that need one call requireKey(), which fails with 503 not_configured.
const optionalKey = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional());

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32),
  TOKEN_ENC_KEY: z.string().regex(/^[0-9a-f]{64}$/i, "must be 32 bytes as 64 hex chars"),
  APP_URL: z.string().url(),
  WEB_URL: z.string().url(),
  META_APP_ID: optionalKey,
  META_APP_SECRET: optionalKey,
  META_CONFIG_ID: optionalKey,
  META_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default("v21.0"),
  RESEND_API_KEY: optionalKey,
  /** Sender for sign-in emails. onboarding@resend.dev only delivers to the Resend account owner until a domain is verified. */
  EMAIL_FROM: z.string().min(3).default("Thrive <onboarding@resend.dev>"),
  ANTHROPIC_API_KEY: optionalKey,
  /** Most a lookup may spend on Claude and web search, in dollars; a follow-up search round that would go past it is skipped. */
  /**
   * "true" lets setup make one empty campaign on the owner's ad account, PAUSED, with no budget, ad sets or ads.
   * Off unless set: setup then only reads from Meta.
   */
  SETUP_CREATE_PAUSED_CAMPAIGN: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  /** Where the thrive-team app is served; team sign-in links and redirects go here. */
  TEAM_WEB_URL: z.string().url().default("http://localhost:3002"),
  /**
   * Which deployment this is. Only "staging" and "local" let the team admin wipe the database from thrive-team
   * (Reset data). Defaults to "production", so a deployment that doesn't set it can never be wiped.
   */
  DEPLOY_ENV: z.enum(["local", "staging", "production"]).default("production"),
  /** The one Thrive staff email that may sign in to thrive-team, as admin. Unset: nobody can. See lib/access.ts. */
  TEAM_ADMIN_EMAIL: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().toLowerCase().email().optional(),
  ),
  LOOKUP_COST_CAP_USD: z.coerce.number().positive().max(10).default(0.6),
  /** ScrapeCreators key for reading public social profiles. Unset: social reads fail with scraper_not_configured. */
  SCRAPECREATORS_API_KEY: optionalKey,
  /** Most ScrapeCreators credits one social read may use (one credit per request; about $1–2 per 1,000). */
  SOCIAL_READ_CREDIT_CAP: z.coerce.number().int().positive().max(10000).default(1500),
  /** Most one ad-plan agent run may spend on models and web searches, in dollars. */
  PLAN_RUN_COST_CAP_USD: z.coerce.number().positive().max(50).default(10),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return parsed.data;
}

let cached: Env | undefined;
export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

type OptionalKey = "META_APP_ID" | "META_APP_SECRET" | "META_CONFIG_ID" | "RESEND_API_KEY" | "ANTHROPIC_API_KEY";

/** Returns a third-party key, or throws 503 not_configured if it isn't set. */
export function requireKey(name: OptionalKey): string {
  const value = env()[name];
  if (!value) {
    throw new ApiError(503, "not_configured", `${name} is not set on the server`, undefined, { key: name });
  }
  return value;
}
