import type { FastifyBaseLogger } from "fastify";
import { z } from "zod";
import type { BusinessStore } from "../lib/businessStore.js";
import type { GatherStore } from "../lib/gather.js";
import type { AdLibrarySource } from "../lib/adLibrary.js";
import { companyBrief, pastAdTotals } from "./companyData.js";
import type { PlanRunStore } from "./planStore.js";
import {
  AGENT_NAMES,
  PLANNERS,
  REVIEWERS,
  RUBRIC,
  SUBMIT_ENTRY,
  SUBMIT_FACTS,
  SUBMIT_PLAN,
  SUBMIT_RESEARCH,
  SUBMIT_SCORES,
  planText,
  researchText,
  systemFor,
  type EntryDraft,
  type FactsNote,
  type Plan,
  type PlannerId,
  type PlanScore,
  type ResearchNote,
  type ReviewerId,
  type RubricKey,
} from "./prompts.js";
import { emptyUsage, type AgentModel, type AgentOutcome, type AgentUsage } from "./runner.js";
import { startAgentData, type AgentDataSession } from "./session.js";
import type { AgentId } from "./tools.js";
import { EntryInput, type JournalKind } from "../journal/entry.js";
import { adPreviewFromProposal } from "../proposals/preview.js";
import { AdProposal, adAssetIds } from "../proposals/schemas.js";
import type { CompanyData } from "./companyData.js";
import { isoDay, type JournalStore } from "../journal/store.js";

// One run of the ad-plan agents. The coordinator is this code: it runs the 5 steps, sends every message (all of
// them stored, for the run screen), adds up the scores and stops the agents whose plans lose.
//
//   1 Gather facts     the data collector fills gaps in what we know (web search, saved with sources); then, when the
//                      business's own ads can't show what works, the ad researcher finds ads that work for businesses
//                      like it (Meta's Ad Library, case studies) and the patterns the planners should follow
//   2 Write plans      4 planners, each from its own angle, in parallel
//   3 Review           4 reviewers score every plan on the same 5 questions
//   4 Rewrite best 2   the top 2 planners fix what reviewers said; the other 2 stop; reviewers score the rewrites
//   5 Write journal    the journal writer turns the best plan into the owner's journal entry, a draft that waits in
//                      the team's Journal to review; once published, the owner approves the ad there
//
// A run only reads data and writes plans. It never creates, changes or pays for an ad.

export const PLAN_RUN_QUEUE = "plan-run";

export interface PlanRunJob {
  planRunId: string;
}

export interface PlanRunQueue {
  enqueue(planRunId: string): Promise<void>;
}

export interface PlanRunDeps {
  runs: PlanRunStore;
  business: BusinessStore;
  gather: GatherStore;
  /** Where step 5 saves the owner's journal entry. */
  journal: JournalStore;
  /** Meta's Ad Library for the ad researcher; null or left out when SCRAPECREATORS_API_KEY isn't set (it uses web search only). */
  adLibrary?: AdLibrarySource | null;
  /** null when ANTHROPIC_API_KEY isn't set: runs fail with not_configured. */
  model: AgentModel | null;
  /** Most a run may spend on models and searches, in millionths of a dollar. */
  costCapMicros?: number;
  now?: () => Date;
  log?: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
}

export const DEFAULT_COST_CAP_MICROS = 10_000_000;

/** Creates a run for the business and queues it, unless one is already waiting or running. */
export async function startPlanRun(runs: PlanRunStore, queue: PlanRunQueue, businessId: string, trigger: string): Promise<string> {
  const latest = await runs.latestRun(businessId);
  if (latest && (latest.status === "queued" || latest.status === "running")) return latest.id;
  const run = await runs.createRun(businessId, trigger);
  await queue.enqueue(run.id);
  return run.id;
}

class RunStop extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface ScoredPlan {
  agent: PlannerId;
  version: number;
  plan: Plan;
  /** Average of every reviewer's every answer, 1 to 5, one decimal. */
  score: number;
  byQuestion: Record<RubricKey, number>;
  fixes: { reviewer: ReviewerId; fix: string }[];
  /** Reasons for any answer scored 2 or lower. */
  lowNotes: string[];
}

export async function runPlanRun(deps: PlanRunDeps, planRunId: string): Promise<void> {
  const { runs, log } = deps;
  const now = () => deps.now?.() ?? new Date();
  const run = await runs.getRun(planRunId);
  if (!run || run.status !== "queued") return;
  const cap = deps.costCapMicros ?? DEFAULT_COST_CAP_MICROS;
  const usage = new Map<string, AgentUsage & { costMicros: number }>();
  let spent = 0;
  let step = 1;

  const say = (from: string, to: string[], text: string, attachment: string | null = null, data?: unknown) =>
    runs.addMessage(run.id, { step, from, to, text, attachment, data });

  await runs.updateRun(run.id, { status: "running", step: 1, startedAt: now() });
  try {
    if (!deps.model) throw new RunStop("not_configured");
    const model = deps.model;
    const session = await startAgentData({ business: deps.business, gather: deps.gather, now }, run.userId, deps.adLibrary);
    if (!session) throw new RunStop("no_business");

    /** One agent, one task. A failure is the agent's, not the run's: it comes back as an outcome with an error. */
    const work = async (agent: AgentId, brief: string, prompt: string, submit: typeof SUBMIT_PLAN): Promise<AgentOutcome> => {
      if (spent >= cap) throw new RunStop("cost_cap");
      let out: AgentOutcome;
      try {
        out = await model.work({ agent, system: systemFor(agent, brief), prompt, submit, ctx: session.contextFor(agent) });
      } catch (err) {
        log?.warn({ err, planRunId, agent }, "plan run agent failed");
        out = { output: null, usage: emptyUsage(), costMicros: 0, error: "failed" };
      }
      spent += out.costMicros;
      const u = usage.get(agent) ?? { ...emptyUsage(), costMicros: 0 };
      for (const k of Object.keys(out.usage) as (keyof AgentUsage)[]) u[k] += out.usage[k];
      u.costMicros += out.costMicros;
      usage.set(agent, u);
      await runs.updateRun(run.id, { costMicros: spent, usage: Object.fromEntries(usage) });
      return out;
    };
    const goTo = async (n: number) => {
      step = n;
      await runs.updateRun(run.id, { step: n });
    };

    // 1. Gather facts
    await say("coordinator", ["data"], "Fill the gaps in what we know before anyone plans. Save what you find with its page.", "Company brief");
    const gathered = await work("data", session.brief, "Check what we know, fill the gaps you can, then hand in your facts note with submit_facts_note.", SUBMIT_FACTS);
    const note = parseFactsNote(gathered.output);
    if (note) {
      await say("data", ["coordinator"], factsNoteLine(note), "Facts sheet", note);
    } else {
      await say("data", ["coordinator"], "I couldn't finish. Planning goes ahead with what we had.", null);
    }
    // 1b. Research what ads work for businesses like this one, when we need to
    let research: { note: ResearchNote; from?: string } | null = null;
    const need = adResearchNeed(session.data);
    if (need) {
      const reuse = await recentResearch(runs, run.businessId, run.id, now());
      if (reuse) {
        research = reuse;
        await say("coordinator", [], `Using the ad research from ${reuse.from}: it's recent enough.`, "Ad research", reuse.note);
      } else {
        const factsBrief = briefWithNote(session, note);
        await say("coordinator", ["researcher"], `${need} Find ads that work for businesses like this one.`, "Facts sheet");
        const found = await work(
          "researcher",
          factsBrief,
          "Find what ads work for businesses like this one and which of those patterns this business can use, then hand in your research with submit_ad_research.",
          SUBMIT_RESEARCH,
        );
        const r = parseResearch(found.output);
        if (r) {
          research = { note: r };
          await say("researcher", ["coordinator"], researchLine(r), "Ad research", r);
        } else {
          await say("researcher", ["coordinator"], "I couldn't finish the research. Planning goes ahead without it.", null);
        }
      }
    }
    const brief = briefWithNote(session, note, research);

    /** Every reviewer scores every plan; plans come back best first. */
    const review = async (plans: { agent: PlannerId; version: number; plan: Plan }[]): Promise<ScoredPlan[]> => {
      const ids = plans.map((p) => p.agent);
      await say("coordinator", [...REVIEWERS], `Score the ${plans.length} plan${plans.length === 1 ? "" : "s"}, 1 to 5, with a reason.`, `${plans.length} plan${plans.length === 1 ? "" : "s"}`);
      const text = plans.map((p) => planText(p.agent, AGENT_NAMES[p.agent], p.plan)).join("\n\n");
      const cards = await Promise.all(
        REVIEWERS.map(async (r) => {
          const out = await work(r, brief, `Score each plan below on the 5 questions:\n${RUBRIC.map((q) => `- ${q.key}: ${q.question}`).join("\n")}\n\n${text}\n\nHand in your score card with submit_scores, one entry per plan id (${ids.join(", ")}).`, SUBMIT_SCORES);
          const card = parseScores(out.output, ids);
          if (card.length) {
            await say(r, ["coordinator"], scoresLine(card, plans), "Scores", card);
          } else {
            await say(r, ["coordinator"], "I couldn't score the plans.", null);
          }
          return { reviewer: r, card };
        }),
      );
      if (!cards.some((c) => c.card.length)) throw new RunStop("no_scores");
      return plans
        .map((p) => {
          const mine = cards.flatMap((c) => c.card.filter((s) => s.plan_id === p.agent).map((s) => ({ reviewer: c.reviewer, s })));
          const byQuestion = Object.fromEntries(
            RUBRIC.map((q) => [q.key, round1(avg(mine.map((m) => m.s.scores[q.key].score)))]),
          ) as Record<RubricKey, number>;
          return {
            ...p,
            score: round1(avg(mine.flatMap((m) => RUBRIC.map((q) => m.s.scores[q.key].score)))),
            byQuestion,
            fixes: mine.filter((m) => m.s.fix).map((m) => ({ reviewer: m.reviewer, fix: m.s.fix })),
            lowNotes: mine.flatMap((m) => RUBRIC.filter((q) => m.s.scores[q.key].score <= 2).map((q) => `${AGENT_NAMES[m.reviewer]} on ${q.key}: ${m.s.scores[q.key].reason}`)),
          };
        })
        .sort((a, b) => b.score - a.score || a.agent.localeCompare(b.agent));
    };

    // 2. Write plans
    await goTo(2);
    await say("coordinator", [...PLANNERS], "Write one plan each, from your angle. Under 400 words.", "Facts sheet");
    const written = await Promise.all(
      PLANNERS.map(async (p) => ({ agent: p, out: await work(p, brief, "Write your ad plan, then hand it in with submit_plan.", SUBMIT_PLAN) })),
    );
    const v1 = new Map<PlannerId, Plan>();
    const stopped: string[] = [];
    for (const { agent, out } of written) {
      const plan = parsePlan(out.output);
      if (plan) {
        v1.set(agent, plan);
        await say(agent, ["coordinator"], `${plan.title}. ${plan.idea}`, "Plan v1", plan);
      } else {
        stopped.push(agent);
        await say(agent, ["coordinator"], "I couldn't write a plan.", null);
      }
    }
    if (!v1.size) throw new RunStop("no_plans");

    // 3. Review
    await goTo(3);
    const first = await review([...v1].map(([agent, plan]) => ({ agent, version: 1, plan })));

    // 4. Rewrite best 2
    await goTo(4);
    const top = first.slice(0, 2);
    const losers = first.slice(2).map((s) => s.agent);
    if (losers.length) {
      stopped.push(...losers);
      await say("coordinator", losers, "Your plan wasn't in the top 2. You're done for this run.", null);
    }
    await runs.updateRun(run.id, { stoppedAgents: stopped });
    const rewritten = await Promise.all(
      top.map(async (s, i) => {
        const notes = [...s.fixes.map((f) => `${AGENT_NAMES[f.reviewer]}: ${f.fix}`), ...s.lowNotes];
        await say("coordinator", [s.agent], `You're ${i === 0 ? "1st" : "2nd"} with ${s.score.toFixed(1)}. ${s.fixes[0]?.fix ?? "Tighten it."}`, "Reviewer notes", { score: s.score, notes });
        const prompt = `Reviewers scored your plan ${s.score.toFixed(1)} out of 5. Rewrite it to fix what they said. Keep what works.\n\n${planText(s.agent, AGENT_NAMES[s.agent], s.plan)}\n\nWhat reviewers said:\n${notes.map((n) => `- ${n}`).join("\n")}\n\nHand in the rewritten plan with submit_plan.`;
        const out = await work(s.agent, brief, prompt, SUBMIT_PLAN);
        const plan = parsePlan(out.output);
        if (plan) {
          await say(s.agent, ["coordinator"], `Rewrite done: ${plan.title}.`, "Plan v2", plan);
          return { agent: s.agent, version: 2, plan };
        }
        await say(s.agent, ["coordinator"], "I couldn't rewrite it. Keep my first version.", null);
        return { agent: s.agent, version: 1, plan: s.plan };
      }),
    );
    const final = await review(rewritten);
    const winner = final[0]!;

    // 5. Write the owner's journal entry
    await goTo(5);
    await say("coordinator", ["writer"], `Write the owner's journal entry for ${winner.plan.title}.`, "Final plan", winner.plan);
    const written5 = await work(
      "writer",
      brief,
      `The team picked this plan. 4 reviewers scored it ${winner.score.toFixed(1)} out of 5.\n\n${planText(winner.agent, AGENT_NAMES[winner.agent], winner.plan)}\n\nWrite the owner's journal entry for it, then hand it in with submit_journal_entry.`,
      SUBMIT_ENTRY,
    );
    const draft = parseEntryDraft(written5.output);
    let entryId: string | null = null;
    if (!draft) {
      await say("writer", ["coordinator"], "I couldn't write the entry.", null);
    } else {
      const published = await deps.journal.list(run.businessId, { status: "published", take: 60 });
      const kind: JournalKind = published.some((e) => e.kind === "first_plan") ? "daily" : "first_plan";
      const ad = parseAd((written5.output as { ad?: unknown } | null)?.ad, session.data);
      if ("problem" in ad) log?.warn({ planRunId, problem: ad.problem }, "journal writer's ad didn't fit the ad schema; the entry shows it as text");
      else if (!ad.ready) log?.info({ planRunId, missing: ad.missing, fixed: ad.fixed }, "journal writer's ad shows as a preview but isn't ready for Meta yet");
      const saved = await deps.journal.saveDraft(
        run.businessId,
        entryFromDraft(draft, winner, { date: isoDay(now()), kind, planRunId: run.id }, "ad" in ad ? { ...ad, data: session.data } : undefined),
      );
      if ("conflict" in saved) {
        await say("writer", ["coordinator"], `${draft.title} The owner already has a published entry for today, so it wasn't saved.`, null);
      } else {
        entryId = saved.entry.id;
        await say("writer", ["coordinator"], draft.title, "Journal entry", { journal_entry_id: entryId });
        await say("coordinator", ["owner"], "Your entry is in Journal to review. The owner sees it once the team publishes it.", null);
      }
    }
    await runs.updateRun(run.id, {
      status: "waiting_owner",
      result: {
        winner: { agent: winner.agent, version: winner.version },
        rounds: [first, final].map((round) => round.map(scoredJson)),
        journal_entry_id: entryId,
      },
      costMicros: spent,
      usage: Object.fromEntries(usage),
    });
    log?.info({ planRunId, costMicros: spent, winner: winner.agent }, "plan run ready for the owner");
  } catch (err) {
    const code = err instanceof RunStop ? err.code : "failed";
    if (!(err instanceof RunStop)) log?.error({ err, planRunId }, "plan run failed");
    await say("coordinator", [], STOP_TEXT[code] ?? STOP_TEXT.failed!, null).catch(() => undefined);
    await runs.updateRun(run.id, { status: "failed", error: code, finishedAt: now(), costMicros: spent, usage: Object.fromEntries(usage) });
  }
}

const STOP_TEXT: Record<string, string> = {
  not_configured: "The run can't start: the AI key isn't set on the server.",
  no_business: "The run can't start: this owner hasn't told us about a business yet.",
  no_plans: "The run stopped: no planner could write a plan.",
  no_scores: "The run stopped: no reviewer could score the plans.",
  cost_cap: "The run stopped: it reached its spending cap.",
  failed: "The run stopped because something went wrong on our side.",
};

// ---------- Reading what agents hand in ----------

const str = (max: number) => z.string().trim().min(1).transform((s) => s.slice(0, max));
const strList = (n: number, max: number) => z.array(z.string()).transform((xs) => xs.map((x) => x.trim()).filter(Boolean).slice(0, n).map((x) => x.slice(0, max)));

const PlanSchema = z.object({
  title: str(80),
  goal: str(200),
  audience: str(400),
  offer: str(300),
  format: z.enum(["photo", "video", "carousel", "reel"]).catch("photo"),
  idea: str(400),
  headline: str(80),
  primary_text: str(300),
  call_to_action: str(30),
  asset_ids: strList(10, 60).catch([]),
  weekly_budget: str(80),
  budget_split: str(300),
  measure: str(300),
  why: strList(6, 300),
  risks: strList(6, 300).catch([]),
});

export function parsePlan(raw: unknown): Plan | null {
  const p = PlanSchema.safeParse(raw);
  return p.success ? p.data : null;
}

const EntryDraftSchema = z.object({
  title: str(90),
  summary: str(280),
  approve_title: str(120),
  approve_reason: str(600),
  the_ad: str(600),
  budget: str(600),
  why: strList(6, 600),
});

export function parseEntryDraft(raw: unknown): EntryDraft | null {
  const p = EntryDraftSchema.safeParse(raw);
  return p.success && p.data.why.length ? p.data : null;
}

export interface WriterAd {
  ad: AdProposal;
  /** True when the ad can go to Meta as it is: it passed our schema untouched and every photo or video is stored. */
  ready: boolean;
  /** Asset ids the ad names that we don't have yet, like a video the owner still has to send. */
  missing: string[];
  /** What we had to fix for the preview, when the writer's ad didn't fit the schema as handed in. */
  fixed: string[];
}

/** Cuts words to n characters at a word break, so nothing ends mid-word. */
const cut = (v: unknown, n: number) => {
  if (typeof v !== "string" || v.trim().length <= n) return v;
  const head = v.trim().slice(0, n + 1);
  const space = head.lastIndexOf(" ");
  return (space > n / 2 ? head.slice(0, space) : head.slice(0, n)).replace(/[\s,;:–-]+$/, "");
};

/**
 * Small, safe fixes so a nearly right ad still shows as a preview: words cut to Meta's lengths, at most 4 reasons,
 * and a stand-in area when the writer couldn't place the business on a map. A fixed ad is shown, never sent to Meta.
 */
function mendAd(raw: unknown): { ad: Record<string, unknown>; fixed: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const ad = structuredClone(raw) as Record<string, any>;
  const fixed: string[] = [];
  const trim = (obj: Record<string, any> | undefined, key: string, n: number, label: string) => {
    if (!obj) return;
    const v = cut(obj[key], n);
    if (v !== obj[key]) {
      obj[key] = v;
      fixed.push(`${label} cut to ${n} characters`);
    }
  };
  trim(ad, "name", 120, "name");
  trim(ad, "primary_text", 125, "primary_text");
  trim(ad, "headline", 40, "headline");
  trim(ad, "description", 30, "description");
  if (Array.isArray(ad.media?.cards)) for (const c of ad.media.cards) {
    trim(c, "headline", 40, "card headline");
    trim(c, "description", 20, "card description");
  }
  if (Array.isArray(ad.why) && ad.why.length > 4) {
    ad.why = ad.why.slice(0, 4);
    fixed.push("why cut to 4 reasons");
  }
  if (typeof ad.why === "string") ad.why = [ad.why];
  const aud = ad.audience && typeof ad.audience === "object" ? ad.audience : (ad.audience = { summary: "People nearby" });
  if (!AdProposal.safeParse({ ...ad, audience: { ...aud } }).success) {
    const locs = Array.isArray(aud.locations) ? aud.locations : [];
    const okLoc = (l: any) => typeof l?.latitude === "number" && typeof l?.longitude === "number" && typeof l?.radius_km === "number";
    if (!locs.length || !locs.every(okLoc)) {
      aud.locations = [{ name: String(locs[0]?.name ?? aud.summary ?? "Nearby").slice(0, 120), latitude: 0, longitude: 0, radius_km: 5 }];
      fixed.push("area has no map point yet");
    }
  }
  return { ad, fixed };
}

/**
 * The writer's ad, checked against our ad schema and against the photos and videos this business really has. A photo
 * or video we don't have yet still shows, as an empty frame, so the owner sees the ad and what's missing.
 */
export function parseAd(raw: unknown, data: CompanyData): WriterAd | { problem: string } {
  let p = AdProposal.safeParse(raw);
  let fixed: string[] = [];
  if (!p.success) {
    const first = p.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    const mended = mendAd(raw);
    if (!mended) return { problem: first };
    p = AdProposal.safeParse(mended.ad);
    if (!p.success) return { problem: first };
    fixed = mended.fixed;
  }
  const known = new Set(data.assets.map((a) => a.id));
  const missing = adAssetIds(p.data.media).filter((id) => !known.has(id));
  return { ad: p.data, ready: !fixed.length && !missing.length, missing, fixed };
}

/** The Page the ad runs as: the business's Facebook or Instagram name, else its own name; its logo when we have one. */
function pageFor(data: CompanyData): { pageName: string; pageImageUrl: string | null } {
  const social = ["facebook", "instagram"].map((n) => data.socialAccounts.find((s) => s.network === n && s.name)).find(Boolean);
  const logo = data.assets.find((a) => a.kind === "logo");
  return { pageName: social?.name ?? data.name, pageImageUrl: logo?.url ?? null };
}

/**
 * The entry the owner will read, built around the writer's words: one action asking them to approve the ad (with the
 * plan attached, for the step that will make it in Meta), then the ad, the weekly money and why. When the writer's ad
 * fits our ad schema, the action carries it and shows it as a preview of the real ad, which already says who sees it,
 * the weekly money and why, so the text blocks are left out.
 */
export function entryFromDraft(
  d: EntryDraft,
  winner: ScoredPlan,
  at: { date: string; kind: JournalKind; planRunId: string },
  withAd?: WriterAd & { data: CompanyData },
): EntryInput {
  const run = { plan_run_id: at.planRunId, agent: winner.agent, version: winner.version, plan: winner.plan };
  const preview = withAd
    ? adPreviewFromProposal(withAd.ad, {
        ...pageFor(withAd.data),
        assetUrl: (id) => withAd.data.assets.find((a) => a.id === id)?.url,
        weeklyBudgetCents: withAd.data.weeklyBudgetCents,
      })
    : undefined;
  return EntryInput.parse({
    date: at.date,
    kind: at.kind,
    title: d.title,
    summary: d.summary,
    plan_run_id: at.planRunId,
    for_you: [
      {
        kind: "new_ad",
        urgent: true,
        title: d.approve_title,
        reason: d.approve_reason,
        approve_label: "Approve",
        skip_label: "Not now",
        ...(withAd
          ? {
              preview,
              // Only an ad that can go to Meta as it is becomes the proposal; otherwise it waits as a draft with what's missing.
              change: withAd.ready
                ? { proposal: withAd.ad, ...run }
                : { ad_draft: withAd.ad, ad_missing_assets: withAd.missing, ad_fixed: withAd.fixed, ...run },
            }
          : { change: run }),
      },
    ],
    blocks: withAd
      ? []
      : [
          { type: "text", heading: "The ad", body: d.the_ad },
          { type: "text", heading: "Each week", body: d.budget },
          d.why.length >= 2 ? { type: "text", heading: "Why this plan", items: d.why } : { type: "text", heading: "Why this plan", body: d.why[0] },
        ],
  });
}

const FactsNoteSchema = z.object({ summary: strList(8, 300), filled: strList(20, 300).catch([]), still_unknown: strList(20, 200).catch([]) });

export function parseFactsNote(raw: unknown): FactsNote | null {
  const p = FactsNoteSchema.safeParse(raw);
  return p.success ? p.data : null;
}

const Answer = z.object({ score: z.coerce.number().transform((n) => Math.max(1, Math.min(5, Math.round(n)))), reason: z.string().trim().max(400).catch("") });

/** Score cards for the given plan ids only, each with all 5 answers; anything else is dropped. */
export function parseScores(raw: unknown, ids: string[]): PlanScore[] {
  const list = (raw as { plans?: unknown } | null)?.plans;
  if (!Array.isArray(list)) return [];
  const out = new Map<string, PlanScore>();
  for (const item of list as Record<string, unknown>[]) {
    const id = typeof item?.plan_id === "string" ? item.plan_id : "";
    if (!ids.includes(id) || out.has(id)) continue;
    const scores = {} as PlanScore["scores"];
    let ok = true;
    for (const q of RUBRIC) {
      const a = Answer.safeParse((item.scores as Record<string, unknown> | undefined)?.[q.key]);
      if (!a.success) ok = false;
      else scores[q.key] = a.data;
    }
    if (ok) out.set(id, { plan_id: id, scores, fix: typeof item.fix === "string" ? item.fix.trim().slice(0, 300) : "" });
  }
  return [...out.values()];
}

// ---------- Message text ----------

function factsNoteLine(n: FactsNote): string {
  const filled = n.filled.length ? `Filled ${n.filled.length} gap${n.filled.length === 1 ? "" : "s"}.` : "Nothing new found.";
  return [filled, n.summary[0]].filter(Boolean).join(" ");
}

function scoresLine(card: PlanScore[], plans: { agent: PlannerId; plan: Plan }[]): string {
  return card
    .map((c) => {
      const p = plans.find((x) => x.agent === c.plan_id)!;
      return `${p.plan.title}: ${round1(avg(RUBRIC.map((q) => c.scores[q.key].score))).toFixed(1)}`;
    })
    .join(", ");
}

function briefWithNote(session: AgentDataSession, note: FactsNote | null, research: { note: ResearchNote; from?: string } | null = null): string {
  // Rebuilt from the snapshot, so it holds anything the data collector saved.
  let text = companyBrief(session.data);
  if (note) {
    text += `\n\n## Data collector's notes\n${note.summary.map((s) => `- ${s}`).join("\n")}${note.still_unknown.length ? `\n- Still unknown: ${note.still_unknown.join(", ")}` : ""}`;
  }
  if (research) text += `\n\n${researchText(research.note, research.from)}`;
  return text;
}

// ---------- Ad research: when it runs ----------

/** Past ads with results in the last 12 months that are enough to show what works for this business itself. */
export const OWN_ADS_ENOUGH = 3;
/** Research younger than this is used again instead of paying for it twice. */
export const RESEARCH_REUSE_DAYS = 30;

/**
 * Why this run needs ad research, or null when it doesn't. The business's own ads are the best evidence; when there
 * are too few with results, the planners would be guessing, so the researcher looks at what works for others.
 */
export function adResearchNeed(d: CompanyData): string | null {
  if (!d.pastAds.length) return "They have no past ads we can learn from.";
  const withResults = pastAdTotals(d, { groupBy: "ad", months: 12, limit: 50 }).rows.filter((r) => r.results > 0).length;
  if (withResults < OWN_ADS_ENOUGH) {
    return `Only ${withResults} of their ads in the last 12 months brought results, too few to show what works.`;
  }
  return null;
}

/** The newest research from this business's earlier runs, when it's recent enough to use again. */
async function recentResearch(runs: PlanRunStore, businessId: string, currentRunId: string, now: Date): Promise<{ note: ResearchNote; from: string } | null> {
  const recent = (await runs.listRuns(businessId, 5)).filter((r) => r.id !== currentRunId && now.getTime() - r.createdAt.getTime() < RESEARCH_REUSE_DAYS * 86_400_000);
  for (const r of recent) {
    if (!r.messageCount) continue;
    const msg = [...(await runs.listMessages(r.id))].reverse().find((m) => m.from === "researcher" && m.attachment === "Ad research");
    const note = msg ? parseResearch(msg.data) : null;
    if (note && msg) return { note, from: isoDay(msg.at) };
  }
  return null;
}

const ResearchSchema = z.object({
  summary: strList(4, 300),
  examples: z
    .array(
      z.object({
        advertiser: str(120),
        link: z.string().trim().url().max(500).refine((u) => /^https:\/\//i.test(u)),
        running_since: str(40),
        shows: str(300),
        offer: str(300),
        button: str(120),
        why_it_fits: str(300),
      }),
    )
    .catch([])
    .transform((xs) => xs.slice(0, 6)),
  patterns: z
    .array(z.object({ pattern: str(80), why: str(400), we_have: str(300) }))
    .catch([])
    .transform((xs) => xs.slice(0, 4)),
  avoid: strList(3, 200).catch([]),
});

export function parseResearch(raw: unknown): ResearchNote | null {
  const p = ResearchSchema.safeParse(raw);
  return p.success && p.data.summary.length && (p.data.patterns.length || p.data.examples.length) ? p.data : null;
}

function researchLine(r: ResearchNote): string {
  const counts = `${r.examples.length} example ad${r.examples.length === 1 ? "" : "s"}, ${r.patterns.length} pattern${r.patterns.length === 1 ? "" : "s"}.`;
  return [counts, r.summary[0]].filter(Boolean).join(" ");
}

function scoredJson(s: ScoredPlan) {
  return { agent: s.agent, version: s.version, score: s.score, by_question: s.byQuestion, plan: s.plan, fixes: s.fixes };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Runs plan runs in this process, one after another as queued. For tests and local runs without Redis. */
export function inlinePlanRunQueue(deps: PlanRunDeps): PlanRunQueue & { idle(): Promise<void>; ids: string[] } {
  const running = new Set<Promise<void>>();
  const ids: string[] = [];
  return {
    ids,
    async enqueue(id) {
      ids.push(id);
      const p = runPlanRun(deps, id).finally(() => running.delete(p));
      running.add(p);
    },
    async idle() {
      while (running.size) await Promise.all(running);
    },
  };
}
