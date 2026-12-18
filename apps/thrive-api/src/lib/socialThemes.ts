import type Anthropic from "@anthropic-ai/sdk";
import type { captionsForSummary } from "./social.js";

// What a business's posts are about: Claude reads the captions of their best posts and writes a few short lines
// on topics, tone, offers and what the posts people liked most have in common. Only the captions are sent.

export interface SocialThemes {
  summarize(input: { posts: ReturnType<typeof captionsForSummary> }): Promise<string[]>;
}

const MODEL = "claude-opus-5-5";

const SYSTEM = `You read the captions of a business's social media posts, best performing first, and describe them for an advertising team.

Write 3 to 8 short lines, each one plain sentence:
- The main topics they post about.
- How they talk (tone, typical words, emojis, calls to action).
- Offers, products or events they promote most.
- What the posts people reacted to most have in common.

Only say what the captions show. Never guess. Never name or describe individual people other than the business itself.
Write in the language the captions use. Call report_themes once.`;

const TOOL: Anthropic.Beta.BetaTool = {
  name: "report_themes",
  description: "Report the themes of the business's posts.",
  input_schema: {
    type: "object",
    properties: { themes: { type: "array", items: { type: "string" } } },
    required: ["themes"],
  },
};

export function claudeSocialThemes(client: Anthropic): SocialThemes {
  return {
    async summarize({ posts }) {
      if (!posts.length) return [];
      const body = posts.map((p, i) => `${i + 1}. [${p.network} ${p.type}, ${p.at}, ${p.reactions} reactions] ${p.text}`).join("\n");
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 4000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort: "low" },
          system: SYSTEM,
          tools: [TOOL],
          tool_choice: { type: "auto" },
          messages: [{ role: "user", content: `<captions>\n${body}\n</captions>\n\nCall report_themes.` }],
        },
        { timeout: 120_000, maxRetries: 1 },
      );
      const res = await stream.finalMessage();
      if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return [];
      const call = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "report_themes");
      const themes = (call?.input as { themes?: unknown } | undefined)?.themes;
      if (!Array.isArray(themes)) return [];
      return themes
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => t.trim().replace(/\s+/g, " ").slice(0, 300))
        .slice(0, 8);
    },
  };
}
