// How a plan run reads on the run screen: who the agents are, where they sit on the map, and what each
// one is doing at a given step. Kept apart from the screen so the rules can be read in one place.
import type { PlanRunDetail, PlanRunMessage } from "./types";

export const STEPS = [
  { short: "Gather facts", title: "Gathering the facts and ads that work" },
  { short: "Write plans", title: "Writing 4 plans" },
  { short: "Review", title: "Reviewing the plans" },
  { short: "Rewrite best 2", title: "Rewriting the best 2" },
  { short: "Write journal", title: "Writing the owner's journal" },
] as const;

export interface Agent {
  id: string;
  name: string;
  initials: string;
  /** Centre on the 960 × 720 map */
  x: number;
  y: number;
  /** What it is doing while it has work: "Writing", "Scoring"… */
  doing: string;
  /** Can search the web. */
  web?: boolean;
}

export const PLANNERS = ["planner_promo", "planner_content", "planner_local", "planner_retargeting"];
export const REVIEWERS = ["reviewer_audience", "reviewer_creative", "reviewer_budget", "reviewer_data"];

export const AGENTS: Agent[] = [
  { id: "coordinator", name: "Coordinator", initials: "CO", x: 480, y: 290, doing: "Working" },
  { id: "data", name: "Data collector", initials: "DC", x: 370, y: 50, doing: "Filling gaps", web: true },
  { id: "researcher", name: "Ad researcher", initials: "AD", x: 590, y: 50, doing: "Researching", web: true },
  { id: "planner_promo", name: "Promo planner", initials: "PP", x: 100, y: 95, doing: "Writing" },
  { id: "planner_content", name: "Content planner", initials: "CP", x: 100, y: 225, doing: "Writing" },
  { id: "planner_local", name: "Local planner", initials: "LP", x: 100, y: 355, doing: "Writing" },
  { id: "planner_retargeting", name: "Retargeting planner", initials: "RP", x: 100, y: 485, doing: "Writing" },
  { id: "reviewer_audience", name: "Audience reviewer", initials: "AR", x: 860, y: 95, doing: "Scoring" },
  { id: "reviewer_creative", name: "Creative reviewer", initials: "CR", x: 860, y: 225, doing: "Scoring" },
  { id: "reviewer_budget", name: "Budget reviewer", initials: "BR", x: 860, y: 355, doing: "Scoring" },
  { id: "reviewer_data", name: "Data checker", initials: "DK", x: 860, y: 485, doing: "Checking", web: true },
  { id: "writer", name: "Journal writer", initials: "JW", x: 330, y: 540, doing: "Writing" },
  { id: "owner", name: "Owner", initials: "OW", x: 630, y: 540, doing: "Reading" },
];

const BY_ID = new Map(AGENTS.map((a) => [a.id, a]));

/** An agent id we don't know yet still gets a name, so a new agent never breaks the screen. */
export function agent(id: string): Pick<Agent, "id" | "name" | "initials"> {
  return BY_ID.get(id) ?? { id, name: id.replace(/_/g, " "), initials: id.slice(0, 2).toUpperCase() };
}

/** "All planners" when a message went to all four, otherwise the names. */
export function recipients(to: string[]): { name: string; initials: string } {
  if (!to.length) return { name: "The team", initials: "·" };
  if (to.length === 1) return agent(to[0]!);
  if (PLANNERS.every((p) => to.includes(p)) && to.length === 4) return { name: "All planners", initials: "4" };
  if (REVIEWERS.every((r) => to.includes(r)) && to.length === 4) return { name: "All reviewers", initials: "4" };
  return { name: to.map((id) => agent(id).name.replace(/ planner$/, "")).join(" + "), initials: String(to.length) };
}

export const involves = (m: PlanRunMessage, id: string) => m.from === id || m.to.includes(id);

export type NodeState = "waiting" | "working" | "done" | "stopped" | "needs_owner";

/**
 * What an agent is doing now:
 * - needs_owner: the run waits for the owner to approve.
 * - stopped: the coordinator stopped it (its plan wasn't in the top 2, or it couldn't write one).
 * - working: the run is live and the agent's latest message in is newer than its latest message out.
 * - done: it has sent something; waiting: not yet.
 */
export function nodeState(run: PlanRunDetail, id: string): NodeState {
  if (id === "owner") return run.status === "waiting_owner" ? "needs_owner" : run.status === "done" ? "done" : "waiting";
  if (run.stopped_agents.includes(id)) return "stopped";
  const msgs = run.messages;
  const lastIn = lastIndex(msgs, (m) => m.to.includes(id));
  const lastOut = lastIndex(msgs, (m) => m.from === id);
  if (run.status === "running" && id !== "coordinator" && lastIn > lastOut) return "working";
  return lastOut >= 0 ? "done" : "waiting";
}

function lastIndex<T>(xs: T[], f: (x: T) => boolean): number {
  for (let i = xs.length - 1; i >= 0; i--) if (f(xs[i]!)) return i;
  return -1;
}

/** Curved line from the coordinator to an agent, and where its message count sits. */
export function linePath(a: Agent): { d: string; lx: number; ly: number } {
  const c = BY_ID.get("coordinator")!;
  if (a.x === c.x) return { d: `M${c.x},${c.y} L${a.x},${a.y}`, lx: c.x, ly: (c.y + a.y) / 2 };
  const ex = a.x < c.x ? a.x + 100 : a.x - 100;
  const mx = (c.x + ex) / 2;
  return {
    d: `M${c.x},${c.y} C${mx},${c.y} ${mx},${a.y} ${ex},${a.y}`,
    lx: mx + (a.x < c.x ? -60 : 60),
    ly: (c.y + a.y) / 2 + (a.y - c.y) * 0.38,
  };
}

/** "3:05" from the run's start. */
export function elapsed(startIso: string, iso: string): string {
  const s = Math.max(0, Math.round((new Date(iso).getTime() - new Date(startIso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
