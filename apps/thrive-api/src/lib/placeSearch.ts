import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_LABEL, KINDS, type Candidate, type Confidence, type Kind } from "./channels.js";

// Asks Claude, with web search, where customers can buy from a business.

export const SEARCH_MODEL = "claude-opus-5-5";
/** Most web searches one lookup may run. Each costs $0.01, plus the result pages it reads. */
export const MAX_SEARCHES = 8;
/** The whole search, all rounds together, stops after this long. */
export const SEARCH_TIME_LIMIT_MS = 90_000;
/** Most request rounds per lookup (a long search turn can pause and continue). */
const MAX_ROUNDS = 4;

export interface SearchInput {
  name: string;
  /** What the owner typed, tidied: a URL, phone, @handle or free text. */
  presence: string;
  website?: string;
  /** Places already found on their own pages or in an earlier attempt. */
  known: Pick<Candidate, "kind" | "name" | "url" | "phone">[];
  /** "What did we miss?" text. */
  hint?: string;
  /** Clues found so far to search for (a handle, a phone, another name): a follow-up round. */
  follow?: string[];
  /** Most web searches for this round; MAX_SEARCHES when not set. */
  maxSearches?: number;
  /** When the whole lookup has to stop (epoch ms); this round ends by then. */
  deadline?: number;
}

export interface SearchUsage {
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  web_search_requests: number;
  rounds: number;
  refused: boolean;
  fallback_used: boolean;
}

export interface SearchResult {
  places: Candidate[];
  /** Other pages of theirs found online (website, link-in-bio), read next for the links they show. */
  pages: string[];
  /** Other identifiers of the business seen in results: handles, phones, emails, other names. */
  clues: { type: "handle" | "phone" | "email" | "name"; value: string }[];
  usage: SearchUsage;
}

export interface SearchHooks {
  /** Called as each web search starts, to move the progress lines along. */
  onSearch?: () => Promise<void> | void;
}

export interface PlaceSearcher {
  search(input: SearchInput, hooks?: SearchHooks): Promise<SearchResult>;
}

/** List prices for claude-opus-5-5 and web search, in millionths of a dollar. */
const PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2, search: 10_000 };

export function costMicros(u: Omit<SearchUsage, "model" | "rounds" | "refused" | "fallback_used">): number {
  return Math.round(
    u.input_tokens * PRICE.input +
      u.output_tokens * PRICE.output +
      u.cache_creation_input_tokens * PRICE.cacheWrite +
      u.cache_read_input_tokens * PRICE.cacheRead +
      u.web_search_requests * PRICE.search,
  );
}

const SYSTEM = `You find every way customers can buy from a small business, so that its ads can send people there.

A sales channel is any place where a customer of this business can buy, order, book, reserve, request a quote, send a message to buy, or call. Include every kind: the business's own website or online store, online ordering pages, delivery apps, marketplaces, booking and appointment sites, social shops, Instagram, Facebook and TikTok profiles where customers send a message to order or book (kind "social_profile"), WhatsApp, SMS and phone numbers that customers use to order or book, catering platforms, and anything else that is a real way to buy. Many small businesses sell only through Instagram or Facebook messages: those profiles count. Leave out X, LinkedIn, YouTube and Pinterest, and pages that only show information with no way to buy or get in touch (a review page, a news article, a directory listing without ordering).

How to search:
1. First find every online presence of this business: website, Google Business Profile, Instagram, Facebook, TikTok, link-in-bio pages (Linktree, Beacons and similar), Yelp and directories, marketplaces, delivery and booking apps, WhatsApp Business.
2. Then look at what each presence shows for buying: the links in a bio, "Order" or "Book" buttons, the phone or WhatsApp number on a Google or Yelp listing.
3. Report each place once.

Rules:
- Only report places that belong to this exact business. Similar names in other cities are different businesses; when you can't tell, report it with confidence "low".
- Use web search to look. Never invent or guess a URL, handle or phone number: report only links and numbers you saw in search results.
- When the owner gave an @handle, find which network it is on (Instagram, TikTok or Facebook) and report that profile.
- confidence: "high" when the page clearly is this business (same name plus a matching website, phone, address or handle); "medium" when the name matches and nothing contradicts it; "low" when unsure.
- name is what the owner would recognise, e.g. "DoorDash", "Your website", "Etsy", "Instagram", "WhatsApp". label is 1 to 3 words for how people buy there, e.g. "Delivery", "Online orders", "Bookings", "Messages", "Quotes", "Calls".
- In pages, list their own pages you found that list links to where they sell, such as their website or a link-in-bio page, so they can be read. Don't put sales channels there.
- In clues, list other identifiers of this business you saw in results and didn't follow: handles, phone numbers, emails, other names it trades under.
- When you're given clues to follow, run targeted searches for them (for example the phone number with the name, or the @handle) and report what they lead to.
- Don't repeat places listed as already found.
- When you're done searching, call report_places exactly once with everything you found. Call it with empty lists if you found nothing new.`;

const REPORT_TOOL: Anthropic.Beta.BetaTool = {
  name: "report_places",
  description: "Report the sales channels found for this business. Call once, at the end.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["places", "pages", "clues"],
    properties: {
      clues: {
        type: "array",
        description: "Other identifiers of this business seen in results.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["type", "value"],
          properties: { type: { type: "string", enum: ["handle", "phone", "email", "name"] }, value: { type: "string" } },
        },
      },
      pages: {
        type: "array",
        description: "Their own website or link-in-bio pages, which list links to where they sell.",
        items: { type: "string" },
      },
      places: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "name", "label", "url", "phone", "confidence", "evidence_url"],
          properties: {
            kind: { type: "string", enum: [...KINDS] },
            name: { type: "string" },
            label: { type: "string" },
            url: { type: ["string", "null"], description: "Link where customers buy. null for phone, SMS or WhatsApp without a link." },
            phone: { type: ["string", "null"], description: "Number with country code, for phone, SMS or WhatsApp." },
            confidence: { type: "string", enum: ["low", "medium", "high"] },
            evidence_url: { type: ["string", "null"], description: "Search result that shows this place belongs to the business." },
          },
        },
      },
    },
  },
};

interface ReportedPlace {
  kind: Kind;
  name: string;
  label: string;
  url: string | null;
  phone: string | null;
  confidence: Confidence;
  evidence_url: string | null;
}

export function describe(input: SearchInput): string {
  const lines = [`Business name: ${input.name}`, `How people find them online (from the owner): ${input.presence}`];
  if (input.website) lines.push(`Their website: ${input.website}`);
  if (input.known.length) {
    lines.push(
      `Already found (don't repeat these):\n${input.known.map((k) => `- ${k.name} (${k.kind}): ${k.url ?? k.phone ?? ""}`).join("\n")}`,
    );
  }
  if (input.hint) lines.push(`The owner says we missed these: "${input.hint}"`);
  if (input.follow?.length) {
    lines.push(`Clues found so far to follow:\n${input.follow.map((f) => `- ${f}`).join("\n")}`);
    lines.push("Search for these clues and report any new places where customers can buy from them, then call report_places.");
  } else {
    lines.push("Find every online presence of theirs and every other place where their customers can buy from them, then call report_places.");
  }
  return lines.join("\n\n");
}

export function claudeSearcher(client: Anthropic, opts: { timeoutMs?: number } = {}): PlaceSearcher {
  return {
    async search(input, hooks = {}) {
      const usage: SearchUsage = {
        model: SEARCH_MODEL,
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        web_search_requests: 0,
        rounds: 0,
        refused: false,
        fallback_used: false,
      };
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: describe(input) }];
      const deadline = Math.min(input.deadline ?? Infinity, Date.now() + (opts.timeoutMs ?? SEARCH_TIME_LIMIT_MS));

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const left = deadline - Date.now();
        if (left < 5_000) break;
        const stream = client.beta.messages.stream(
          {
            model: SEARCH_MODEL,
            max_tokens: 16000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            thinking: { type: "adaptive" },
            output_config: { effort: "medium" },
            system: SYSTEM,
            tools: [{ type: "web_search_20260318", name: "web_search", max_uses: input.maxSearches ?? MAX_SEARCHES }, REPORT_TOOL],
            tool_choice: { type: "auto" },
            messages,
          },
          { timeout: left, maxRetries: round === 0 ? 1 : 0 },
        );
        stream.on("streamEvent", (event) => {
          if (event.type === "content_block_start" && event.content_block.type === "server_tool_use") {
            void Promise.resolve(hooks.onSearch?.()).catch(() => undefined);
          }
        });
        const res = await stream.finalMessage();
        usage.rounds++;
        usage.model = res.model;
        usage.input_tokens += res.usage.input_tokens;
        usage.output_tokens += res.usage.output_tokens;
        usage.cache_creation_input_tokens += res.usage.cache_creation_input_tokens ?? 0;
        usage.cache_read_input_tokens += res.usage.cache_read_input_tokens ?? 0;
        usage.web_search_requests += res.usage.server_tool_use?.web_search_requests ?? 0;
        if ((res.usage.iterations ?? []).some((i) => i.type === "fallback_message")) usage.fallback_used = true;

        if (res.stop_reason === "refusal") {
          usage.refused = true;
          return { places: [], pages: [], clues: [], usage };
        }
        const report = res.content.find(
          (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "report_places",
        );
        if (report) return { places: toCandidates(report.input), pages: toPages(report.input), clues: toClues(report.input), usage };
        if (res.stop_reason === "pause_turn") {
          messages.push({ role: "assistant", content: res.content });
          continue;
        }
        // Finished without reporting: ask once more for the report, without more searching.
        messages.push({ role: "assistant", content: res.content });
        messages.push({ role: "user", content: "Call report_places now with what you found." });
      }
      return { places: [], pages: [], clues: [], usage };
    },
  };
}

/** The clues list from the tool input: known types and short values only, at most 10. */
export function toClues(input: unknown): SearchResult["clues"] {
  const list = (input as { clues?: unknown })?.clues;
  if (!Array.isArray(list)) return [];
  const out: SearchResult["clues"] = [];
  for (const raw of list as { type?: unknown; value?: unknown }[]) {
    if (!raw || typeof raw.value !== "string" || raw.value.length > 120) continue;
    if (raw.type === "handle" || raw.type === "phone" || raw.type === "email" || raw.type === "name") out.push({ type: raw.type, value: raw.value });
  }
  return out.slice(0, 10);
}

/** Adds up the usage of several search rounds. */
export function addUsage(a: SearchUsage | null, b: SearchUsage): SearchUsage {
  if (!a) return { ...b };
  return {
    model: b.model,
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    cache_creation_input_tokens: a.cache_creation_input_tokens + b.cache_creation_input_tokens,
    cache_read_input_tokens: a.cache_read_input_tokens + b.cache_read_input_tokens,
    web_search_requests: a.web_search_requests + b.web_search_requests,
    rounds: a.rounds + b.rounds,
    refused: a.refused || b.refused,
    fallback_used: a.fallback_used || b.fallback_used,
  };
}

/** The pages list from the tool input: http(s) links only, at most 5. */
export function toPages(input: unknown): string[] {
  const list = (input as { pages?: unknown })?.pages;
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    try {
      const u = new URL(raw.trim());
      if (/^https?:$/.test(u.protocol)) out.push(u.toString());
    } catch {
      // not a link
    }
  }
  return [...new Set(out)].slice(0, 5);
}

/** Checks the tool input, since it is model output. Drops anything malformed. */
export function toCandidates(input: unknown): Candidate[] {
  const list = (input as { places?: unknown })?.places;
  if (!Array.isArray(list)) return [];
  const out: Candidate[] = [];
  for (const raw of list as Partial<ReportedPlace>[]) {
    if (!raw || !KINDS.includes(raw.kind as Kind)) continue;
    const kind = raw.kind as Kind;
    const url = typeof raw.url === "string" && raw.url.trim() ? raw.url.trim() : undefined;
    const phone = typeof raw.phone === "string" && raw.phone.trim() ? raw.phone.trim() : undefined;
    if (!url && !phone) continue;
    out.push({
      kind,
      name: (typeof raw.name === "string" && raw.name.trim()) || DEFAULT_LABEL[kind],
      label: ((typeof raw.label === "string" && raw.label.trim()) || DEFAULT_LABEL[kind]).slice(0, 24),
      url,
      phone,
      confidence: raw.confidence === "high" || raw.confidence === "medium" ? raw.confidence : "low",
      origin: "search",
    });
  }
  return out;
}
