import type Anthropic from "@anthropic-ai/sdk";
import type { CrawlState } from "./crawl.js";
import { CRAWL_KEYS, cleanFacts, type FactInput } from "./facts.js";
import type { SearchUsage } from "./placeSearch.js";

// The facts step of a lookup: Claude reads the text of the business's own pages, already loaded by the crawl,
// and fills the fact catalog, each with how sure it is, the page and a short quote. No web search, no new pages.

export interface FactReaderInput {
  name: string;
  pages: { url: string; text: string }[];
}

export interface FactReader {
  read(input: FactReaderInput, opts: { timeoutMs: number }): Promise<{ facts: FactInput[]; usage: SearchUsage }>;
}

const MODEL = "claude-opus-5-5";

/** Likely cost of one read, in millionths of a dollar, to check it fits in what's left of the lookup's cap. */
export function estimateReadMicros(input: FactReaderInput): number {
  const chars = input.pages.reduce((t, p) => t + p.text.length, 0) + 6000;
  // About 4 characters a token, $4 per million input tokens; up to ~4,000 output tokens at $20 per million.
  return Math.round((chars / 4) * 4 + 4000 * 20);
}

const SYSTEM = `You read a small business's own web pages and write down facts about it for an advertising team.

Rules:
- Only write what the pages say or clearly show. Never guess or fill in from general knowledge.
- Each fact has: key (from the list), value, confidence, source_url (the page it came from) and evidence (a short quote from that page, at most 20 words).
- confidence: "high" when the page states it plainly, "medium" when it is implied or partly stated, "low" when unsure.
- Lists: give each item as its own string. Keep values short and in plain words.
- Leave out any key the pages don't cover. It's fine to report only a few facts.
- Write values in the language the pages use.

Keys:
${CRAWL_KEYS.map((d) => `- ${d.key}${d.list ? " (list)" : ""}: ${d.about}`).join("\n")}

When done, call report_facts once with every fact you found.`;

const REPORT_TOOL: Anthropic.Beta.BetaTool = {
  name: "report_facts",
  description: "Report the facts found on the business's pages.",
  input_schema: {
    type: "object",
    properties: {
      facts: {
        type: "array",
        items: {
          type: "object",
          properties: {
            key: { type: "string", enum: CRAWL_KEYS.map((d) => d.key) },
            value: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
            confidence: { type: "string", enum: ["high", "medium", "low"] },
            source_url: { type: "string" },
            evidence: { type: "string" },
          },
          required: ["key", "value", "confidence", "source_url"],
        },
      },
    },
    required: ["facts"],
  },
};

export function claudeFactReader(client: Anthropic): FactReader {
  return {
    async read(input, { timeoutMs }) {
      const usage: SearchUsage = {
        model: MODEL,
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        web_search_requests: 0,
        rounds: 1,
        refused: false,
        fallback_used: false,
      };
      const pages = input.pages.map((p) => `<page url="${p.url}">\n${p.text}\n</page>`).join("\n\n");
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 8000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort: "low" },
          system: SYSTEM,
          tools: [REPORT_TOOL],
          tool_choice: { type: "auto" },
          messages: [{ role: "user", content: `Business: ${input.name}\n\nIts pages:\n\n${pages}\n\nCall report_facts with what these pages say.` }],
        },
        { timeout: timeoutMs, maxRetries: 1 },
      );
      const res = await stream.finalMessage();
      usage.model = res.model;
      usage.input_tokens = res.usage.input_tokens;
      usage.output_tokens = res.usage.output_tokens;
      usage.cache_creation_input_tokens = res.usage.cache_creation_input_tokens ?? 0;
      usage.cache_read_input_tokens = res.usage.cache_read_input_tokens ?? 0;
      if ((res.usage.iterations ?? []).some((i) => i.type === "fallback_message")) usage.fallback_used = true;
      if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") {
        usage.refused = res.stop_reason === "refusal";
        return { facts: [], usage };
      }
      const report = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "report_facts");
      const facts = cleanFacts((report?.input as { facts?: unknown } | undefined)?.facts, new Set(CRAWL_KEYS.map((d) => d.key)));
      // A quote must come from a page we gave it.
      const urls = new Set(input.pages.map((p) => p.url));
      return { facts: facts.map((f) => (f.sourceUrl && !urls.has(f.sourceUrl) ? { ...f, sourceUrl: null } : f)), usage };
    },
  };
}

/** Facts the crawl itself proved, without AI: their domains, handles, emails and cities. */
export function crawlFacts(state: CrawlState): FactInput[] {
  const out: FactInput[] = [];
  const list = (key: string, values: Iterable<string>, confidence: FactInput["confidence"]) => {
    const v = [...new Set(values)].filter(Boolean).slice(0, 12);
    if (v.length) out.push({ key, value: v, confidence });
  };
  list("web.domains", state.facts.domains, "high");
  list("social.handles", [...state.facts.handles].map((h) => `@${h}`), "high");
  list("contact.email", state.facts.emails, "high");
  if (state.facts.cities.size) {
    out.push({ key: "area.served", value: [...state.facts.cities].map((c) => c.replace(/\b\w/g, (x) => x.toUpperCase())).join(", "), confidence: "low" });
  }
  return out;
}
