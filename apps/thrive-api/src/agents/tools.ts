import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { cleanFacts, FACT_KEYS, type FactInput } from "../lib/facts.js";
import { LIBRARY_MAX_ADS, LONG_RUNNING_DAYS, type AdLibrarySource } from "../lib/adLibrary.js";
import { findAssets, getFacts, pastAdTotals, searchCompany, type CompanyData } from "./companyData.js";

// The tools the ad-plan agents get, and who gets which.
//
// - Every agent reads our stored data for the business it plans for: the same read-only tools for all.
// - Only the data collector and the data checker can search the web.
// - Only the data collector can save something new, and only with the page it came from and a quote. Nothing an
//   agent does changes ads, budgets or anything outside Thrive's database.
// - Only the ad researcher can search Meta's Ad Library, for ads other businesses like this one run now.

export const AGENT_IDS = [
  "coordinator",
  "data",
  "researcher",
  "planner_promo",
  "planner_content",
  "planner_local",
  "planner_retargeting",
  "reviewer_audience",
  "reviewer_creative",
  "reviewer_budget",
  "reviewer_data",
  "writer",
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export type ToolName = "get_facts" | "get_past_ads" | "find_assets" | "search_company_data" | "web_search" | "save_finding" | "search_ad_library";

const READ: ToolName[] = ["get_facts", "get_past_ads", "find_assets", "search_company_data"];

/** Which tools each agent may call. Anything not listed is refused, even if a model asks for it. */
export const AGENT_TOOLS: Record<AgentId, ToolName[]> = {
  coordinator: READ,
  data: [...READ, "web_search", "save_finding"],
  researcher: [...READ, "web_search", "search_ad_library"],
  planner_promo: READ,
  planner_content: READ,
  planner_local: READ,
  planner_retargeting: READ,
  reviewer_audience: READ,
  reviewer_creative: READ,
  reviewer_budget: READ,
  reviewer_data: [...READ, "web_search"],
  writer: READ,
};

export function canUse(agent: AgentId, tool: string): tool is ToolName {
  return (AGENT_TOOLS[agent] as string[]).includes(tool);
}

/** Web searches one agent may make in a run. */
export const WEB_SEARCH_MAX_USES = 8;

/** Ad Library searches one run may make. Each costs a ScrapeCreators credit. */
export const AD_LIBRARY_MAX_SEARCHES = 4;

const KEYS = FACT_KEYS.map((d) => d.key);
const PREFIXES = [...new Set(KEYS.map((k) => k.split(".")[0]!))];

const DEFS: Record<Exclude<ToolName, "web_search">, Anthropic.Beta.BetaTool> = {
  get_facts: {
    name: "get_facts",
    description:
      "Facts we stored about this business, each with its source, how sure we are, the page it came from and a short quote. " +
      `Ask for exact keys or a group (${PREFIXES.join(", ")}). best_only gives one value per key; leave it off to see every source, for example to check when they disagree.`,
    input_schema: {
      type: "object",
      properties: {
        keys: { type: "array", items: { type: "string" }, description: "Keys like offer.prices, or groups like offer. Empty for all." },
        best_only: { type: "boolean" },
      },
    },
  },
  get_past_ads: {
    name: "get_past_ads",
    description:
      "Results of the ads this business ran on Facebook and Instagram, already added up. Results = sales + sign-ups + calls + messages. " +
      "Group by ad (with the ad's text), campaign or month. Money is in the ad account's currency.",
    input_schema: {
      type: "object",
      properties: {
        group_by: { type: "string", enum: ["ad", "campaign", "month"] },
        months: { type: "integer", minimum: 1, maximum: 37, description: "Only the last N months. Leave out for all we have." },
        sort: { type: "string", enum: ["spend", "results", "cost_per_result"] },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
      required: ["group_by"],
    },
  },
  find_assets: {
    name: "find_assets",
    description: "Photos, videos and logos of the business, as links with a written description. Search the descriptions with query.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["photo", "video", "logo"] },
        query: { type: "string", description: "Words to look for in the descriptions, like 'tacos close-up'." },
        limit: { type: "integer", minimum: 1, maximum: 40 },
      },
    },
  },
  search_company_data: {
    name: "search_company_data",
    description:
      "Search everything stored about this business at once: facts, past ad text, photo descriptions, social profiles and places. " +
      "Returns the best matches with an id and type, so you can ask the other tools for more.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 25 } },
      required: ["query"],
    },
  },
  search_ad_library: {
    name: "search_ad_library",
    description:
      "Search Meta's Ad Library for ads running now on Facebook and Instagram, by words in the ad. Use it to find what businesses like this one " +
      "advertise and how: search by kind of business, dish or service, and offer (like 'tacos lunch special' or 'pizza family deal'). " +
      `Ads come back longest-running first. The library shows no results, so an ad running ${LONG_RUNNING_DAYS} days or more is the best sign it works: its owner keeps paying for it. ` +
      `At most ${AD_LIBRARY_MAX_SEARCHES} searches a run.`,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "2 to 5 words found in the ads." },
        country: { type: "string", description: "Two-letter country code where the ads run, like US or BR. ALL for every country." },
      },
      required: ["query", "country"],
    },
  },
  save_finding: {
    name: "save_finding",
    description:
      "Save one fact you found on the web that we didn't have. Only what the page says plainly. Give the page's address and a short quote from it. " +
      "It is saved with source 'web', next to what we already had; it never replaces the owner's answers.",
    input_schema: {
      type: "object",
      properties: {
        key: { type: "string", enum: KEYS.filter((k) => !["business.name", "business.found_online", "budget.weekly", "owner.notes"].includes(k)) },
        value: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
        confidence: { type: "string", enum: ["high", "medium", "low"] },
        source_url: { type: "string" },
        evidence: { type: "string", description: "A short quote from the page, at most 20 words." },
      },
      required: ["key", "value", "confidence", "source_url", "evidence"],
    },
  },
};

/** The tool list to send to the model for one agent. */
export function toolsFor(agent: AgentId, has: { adLibrary?: boolean } = {}): Anthropic.Beta.BetaToolUnion[] {
  return AGENT_TOOLS[agent].filter((t) => t !== "search_ad_library" || has.adLibrary).map((t) =>
    t === "web_search" ? ({ type: "web_search_20260318", name: "web_search", max_uses: WEB_SEARCH_MAX_USES } as const) : DEFS[t],
  );
}

export interface ToolContext {
  agent: AgentId;
  data: CompanyData;
  /** Saves facts with source "web" for this business. Called only for save_finding. */
  saveFindings: (facts: FactInput[]) => Promise<void>;
  /** Meta's Ad Library, when SCRAPECREATORS_API_KEY is set. Searches share one allowance per run. */
  adLibrary?: { source: AdLibrarySource; searchesLeft: { n: number } } | null;
}

export interface ToolResult {
  content: string;
  isError: boolean;
}

const FactsIn = z.object({ keys: z.array(z.string().max(60)).max(30).optional(), best_only: z.boolean().optional() });
const AdsIn = z.object({
  group_by: z.enum(["ad", "campaign", "month"]),
  months: z.number().int().min(1).max(37).optional(),
  sort: z.enum(["spend", "results", "cost_per_result"]).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
const AssetsIn = z.object({ kind: z.enum(["photo", "video", "logo"]).optional(), query: z.string().max(200).optional(), limit: z.number().int().min(1).max(40).optional() });
const SearchIn = z.object({ query: z.string().min(1).max(200), limit: z.number().int().min(1).max(25).optional() });
const LibraryIn = z.object({
  query: z.string().trim().min(2).max(100),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2}|ALL)$/)
    .catch("ALL"),
});
const FindingIn = z.object({
  key: z.string(),
  value: z.union([z.string(), z.array(z.string())]),
  confidence: z.enum(["high", "medium", "low"]),
  source_url: z.string().url().max(500).refine((u) => /^https:\/\//i.test(u), "use the https page address"),
  evidence: z.string().min(3).max(300),
});

/**
 * Runs one client tool call for an agent. web_search runs on the model provider's side and never comes here.
 * Every answer is JSON and short: lists are capped, so an agent never gets thousands of rows.
 */
export async function runTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolResult> {
  if (!canUse(ctx.agent, name) || name === "web_search") return err(`You don't have the ${name} tool.`);
  const d = ctx.data;
  switch (name) {
    case "get_facts": {
      const p = FactsIn.safeParse(input ?? {});
      if (!p.success) return err("keys must be a list of fact keys or groups.");
      const facts = getFacts(d, { keys: p.data.keys, bestOnly: p.data.best_only });
      return ok({ facts, ...(facts.length ? {} : { note: "Nothing stored for those keys. Say it's unknown; don't guess." }) });
    }
    case "get_past_ads": {
      const p = AdsIn.safeParse(input);
      if (!p.success) return err("group_by must be ad, campaign or month.");
      if (!d.pastAds.length) return ok({ rows: [], note: "No past ads stored for this business." });
      return ok(pastAdTotals(d, { groupBy: p.data.group_by, months: p.data.months, sort: p.data.sort, limit: p.data.limit }));
    }
    case "find_assets": {
      const p = AssetsIn.safeParse(input ?? {});
      if (!p.success) return err("kind must be photo, video or logo.");
      return ok({ assets: findAssets(d, p.data) });
    }
    case "search_company_data": {
      const p = SearchIn.safeParse(input);
      if (!p.success) return err("Give a query of a few words.");
      return ok({ hits: searchCompany(d, p.data.query, p.data.limit) });
    }
    case "search_ad_library": {
      const lib = ctx.adLibrary;
      if (!lib) return err("The Ad Library isn't connected here. Use web_search instead.");
      const p = LibraryIn.safeParse(input);
      if (!p.success) return err("Give a query of a few words and a two-letter country code.");
      if (lib.searchesLeft.n <= 0) return err(`You've used all ${AD_LIBRARY_MAX_SEARCHES} Ad Library searches for this run. Hand in what you have.`);
      lib.searchesLeft.n--;
      let ads;
      try {
        ads = await lib.source.search(p.data);
      } catch {
        return err("The Ad Library search failed. Try other words once, or use web_search.");
      }
      const long = ads.filter((a) => (a.days_running ?? 0) >= LONG_RUNNING_DAYS);
      return ok({
        ads: ads.slice(0, LIBRARY_MAX_ADS),
        long_running: long.length,
        searches_left: lib.searchesLeft.n,
        note: ads.length
          ? `Longest-running first. Only ads running ${LONG_RUNNING_DAYS}+ days say something about what works; big brands with huge budgets prove less for a small business.`
          : "No ads found. Try broader words, or another country.",
      });
    }
    case "save_finding": {
      const p = FindingIn.safeParse(input);
      if (!p.success) return err(`Not saved: ${p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}.`);
      const allowed = new Set((DEFS.save_finding.input_schema.properties as { key: { enum: string[] } }).key.enum);
      const [fact] = cleanFacts([p.data], allowed);
      if (!fact || !fact.sourceUrl) return err("Not saved: use a key from the list, a value and the page's https address.");
      await ctx.saveFindings([fact]);
      return ok({ saved: { key: fact.key, value: fact.value, source: "web", source_url: fact.sourceUrl } });
    }
  }
  return err(`Unknown tool ${name}.`);
}

const ok = (v: unknown): ToolResult => ({ content: JSON.stringify(v), isError: false });
const err = (message: string): ToolResult => ({ content: JSON.stringify({ error: message }), isError: true });
