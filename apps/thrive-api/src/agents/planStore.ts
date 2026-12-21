import type { Prisma, PrismaClient } from "@prisma/client";

// Storage for plan runs and the messages between agents. Every message is kept, so the run screen can show a run
// live and replay it later.

export type PlanRunStatus = "queued" | "running" | "waiting_owner" | "done" | "failed";

export interface PlanRunRecord {
  id: string;
  businessId: string;
  userId: string;
  status: PlanRunStatus;
  step: number;
  trigger: string;
  stoppedAgents: string[];
  result: unknown;
  usage: unknown;
  costMicros: number | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

export interface PlanRunPatch {
  status?: PlanRunStatus;
  step?: number;
  stoppedAgents?: string[];
  result?: unknown;
  usage?: unknown;
  costMicros?: number;
  error?: string | null;
  startedAt?: Date;
  finishedAt?: Date;
}

export interface PlanMessageInput {
  step: number;
  from: string;
  to: string[];
  text: string;
  attachment?: string | null;
  data?: unknown;
}

export interface PlanMessageRecord extends Required<Omit<PlanMessageInput, "data">> {
  id: string;
  data: unknown;
  at: Date;
}

export interface PlanRunStore {
  createRun(businessId: string, trigger: string): Promise<PlanRunRecord>;
  getRun(id: string): Promise<PlanRunRecord | null>;
  latestRun(businessId: string): Promise<PlanRunRecord | null>;
  listRuns(businessId: string, take: number): Promise<(PlanRunRecord & { messageCount: number })[]>;
  updateRun(id: string, patch: PlanRunPatch): Promise<void>;
  addMessage(runId: string, m: PlanMessageInput): Promise<PlanMessageRecord>;
  /** Oldest first. */
  listMessages(runId: string): Promise<PlanMessageRecord[]>;
}

const RUN_SELECT = {
  id: true,
  businessId: true,
  status: true,
  step: true,
  trigger: true,
  stoppedAgents: true,
  result: true,
  usage: true,
  costMicros: true,
  error: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  business: { select: { userId: true } },
} as const;

type RunRow = Prisma.PlanRunGetPayload<{ select: typeof RUN_SELECT }>;

function toRun(r: RunRow): PlanRunRecord {
  const { business, ...rest } = r;
  return { ...rest, status: rest.status as PlanRunStatus, userId: business.userId };
}

const json = (v: unknown) => (v === undefined ? undefined : v === null ? ({} as Prisma.InputJsonValue) : (v as Prisma.InputJsonValue));

export function prismaPlanRunStore(db: PrismaClient): PlanRunStore {
  return {
    async createRun(businessId, trigger) {
      return toRun(await db.planRun.create({ data: { businessId, trigger }, select: RUN_SELECT }));
    },
    async getRun(id) {
      const r = await db.planRun.findUnique({ where: { id }, select: RUN_SELECT });
      return r ? toRun(r) : null;
    },
    async latestRun(businessId) {
      const r = await db.planRun.findFirst({ where: { businessId }, orderBy: { createdAt: "desc" }, select: RUN_SELECT });
      return r ? toRun(r) : null;
    },
    async listRuns(businessId, take) {
      const rows = await db.planRun.findMany({
        where: { businessId },
        orderBy: { createdAt: "desc" },
        take,
        select: { ...RUN_SELECT, _count: { select: { messages: true } } },
      });
      return rows.map(({ _count, ...r }) => ({ ...toRun(r), messageCount: _count.messages }));
    },
    async updateRun(id, patch) {
      const { result, usage, ...rest } = patch;
      await db.planRun.update({ where: { id }, data: { ...rest, result: json(result), usage: json(usage) } });
    },
    async addMessage(runId, m) {
      const r = await db.planRunMessage.create({
        data: { runId, step: m.step, from: m.from, to: m.to, text: m.text, attachment: m.attachment ?? null, data: json(m.data) },
      });
      return { id: r.id, step: r.step, from: r.from, to: r.to, text: r.text, attachment: r.attachment, data: r.data, at: r.at };
    },
    async listMessages(runId) {
      const rows = await db.planRunMessage.findMany({ where: { runId }, orderBy: [{ at: "asc" }, { id: "asc" }] });
      return rows.map((r) => ({ id: r.id, step: r.step, from: r.from, to: r.to, text: r.text, attachment: r.attachment, data: r.data, at: r.at }));
    },
  };
}
