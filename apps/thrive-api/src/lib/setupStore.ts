import type { Prisma, PrismaClient } from "@prisma/client";

export type SetupStatus = "running" | "ready" | "failed";

/** One part of setup and how it went. */
export interface SetupStep {
  key: "meta_access" | "campaign" | "email";
  state: "done" | "skipped" | "failed";
  detail?: string;
}

export interface SetupRecord {
  id: string;
  userId: string;
  status: SetupStatus;
  attempt: number;
  steps: SetupStep[];
  error: string | null;
  metaCampaignId: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  emailedAt: Date | null;
}

export type SetupPatch = Partial<Pick<SetupRecord, "status" | "steps" | "error" | "metaCampaignId" | "finishedAt" | "emailedAt">>;

export interface SetupStore {
  get(userId: string): Promise<SetupRecord | null>;
  getById(id: string): Promise<SetupRecord | null>;
  /** Starts setup, or runs it again: status running, attempt + 1, error cleared. Keeps the campaign id. */
  start(userId: string, at: Date): Promise<SetupRecord>;
  update(id: string, patch: SetupPatch): Promise<void>;
}

const SELECT = {
  id: true,
  userId: true,
  status: true,
  attempt: true,
  steps: true,
  error: true,
  metaCampaignId: true,
  startedAt: true,
  finishedAt: true,
  emailedAt: true,
} as const;

function toRecord(r: Prisma.SetupGetPayload<{ select: typeof SELECT }>): SetupRecord {
  return { ...r, steps: Array.isArray(r.steps) ? (r.steps as unknown as SetupStep[]) : [] };
}

export function prismaSetupStore(db: PrismaClient): SetupStore {
  return {
    async get(userId) {
      const r = await db.setup.findUnique({ where: { userId }, select: SELECT });
      return r ? toRecord(r) : null;
    },
    async getById(id) {
      const r = await db.setup.findUnique({ where: { id }, select: SELECT });
      return r ? toRecord(r) : null;
    },
    async start(userId, at) {
      const fresh = { status: "running" as const, error: null, steps: [], startedAt: at, finishedAt: null };
      const r = await db.setup.upsert({
        where: { userId },
        create: { userId, ...fresh },
        update: { ...fresh, attempt: { increment: 1 } },
        select: SELECT,
      });
      return toRecord(r);
    },
    async update(id, patch) {
      const { steps, ...rest } = patch;
      await db.setup.update({
        where: { id },
        data: { ...rest, ...(steps ? { steps: steps as unknown as Prisma.InputJsonValue } : {}) },
      });
    },
  };
}
