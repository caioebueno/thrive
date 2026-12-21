import type Anthropic from "@anthropic-ai/sdk";
import { costMicros } from "../lib/placeSearch.js";
import { runTool, toolsFor, type AgentId, type ToolContext } from "./tools.js";

// Runs one agent on one task: the model reads, calls its data tools as often as it needs (web search runs on the
// provider's side), and ends by handing its work in on a form (a submit_* tool). The runner checks every tool call
// against the agent's allowed list, caps the turns, and adds up tokens and cost.

export interface AgentTask {
  agent: AgentId;
  system: { shared: string; role: string };
  prompt: string;
  /** The form the agent hands its work in on. */
  submit: Anthropic.Beta.BetaTool;
  ctx: ToolContext;
}

export interface AgentUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  web_search_requests: number;
  tool_calls: number;
  turns: number;
}

export interface AgentOutcome {
  /** What the agent handed in, or null when it didn't (refused, ran out of turns, or failed). */
  output: unknown;
  usage: AgentUsage;
  costMicros: number;
  error: string | null;
}

export interface AgentModel {
  work(task: AgentTask): Promise<AgentOutcome>;
}

export const emptyUsage = (): AgentUsage => ({
  input_tokens: 0,
  output_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  web_search_requests: 0,
  tool_calls: 0,
  turns: 0,
});

const MODEL = "claude-opus-5-5";
/** Model calls one agent may make for one task. The last one must hand the work in. */
const MAX_TURNS = 10;
const CALL_TIMEOUT_MS = 3 * 60_000;

export function claudeAgentModel(client: Anthropic): AgentModel {
  return {
    async work(task) {
      const usage = emptyUsage();
      const tools: Anthropic.Beta.BetaToolUnion[] = [...toolsFor(task.agent, { adLibrary: Boolean(task.ctx.adLibrary) }), task.submit];
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: task.prompt }];
      const system: Anthropic.Beta.BetaTextBlockParam[] = [
        { type: "text", text: task.system.shared, cache_control: { type: "ephemeral" } },
        { type: "text", text: task.system.role },
      ];
      const done = (output: unknown, error: string | null): AgentOutcome => ({ output, usage, costMicros: costMicros(usage), error });

      for (let turn = 0; turn < MAX_TURNS; turn++) {
        const last = turn === MAX_TURNS - 1;
        const stream = client.beta.messages.stream(
          {
            model: MODEL,
            max_tokens: 8000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            system,
            tools,
            messages,
            // On the last turn the agent must hand in what it has. Forcing a tool can't go with thinking.
            ...(last
              ? { tool_choice: { type: "tool" as const, name: task.submit.name } }
              : { thinking: { type: "adaptive" as const }, output_config: { effort: "medium" as const }, tool_choice: { type: "auto" as const } }),
          },
          { timeout: CALL_TIMEOUT_MS, maxRetries: 1 },
        );
        const res = await stream.finalMessage();
        usage.turns++;
        usage.input_tokens += res.usage.input_tokens;
        usage.output_tokens += res.usage.output_tokens;
        usage.cache_creation_input_tokens += res.usage.cache_creation_input_tokens ?? 0;
        usage.cache_read_input_tokens += res.usage.cache_read_input_tokens ?? 0;
        usage.web_search_requests += res.usage.server_tool_use?.web_search_requests ?? 0;
        if (res.stop_reason === "refusal") return done(null, "refused");

        messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
        // A long server-side search pauses the turn; send it back as it is to let it go on.
        if (res.stop_reason === "pause_turn") continue;

        const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
        const submitted = calls.find((c) => c.name === task.submit.name);
        if (submitted) return done(submitted.input, null);
        if (!calls.length) {
          messages.push({ role: "user", content: `Hand in your work now with ${task.submit.name}.` });
          continue;
        }
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const c of calls) {
          usage.tool_calls++;
          const r = await runTool(task.ctx, c.name, c.input);
          results.push({ type: "tool_result", tool_use_id: c.id, content: r.content, is_error: r.isError });
        }
        messages.push({ role: "user", content: results });
      }
      return done(null, "no_answer");
    },
  };
}
