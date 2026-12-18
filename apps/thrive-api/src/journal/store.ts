import type { Prisma, PrismaClient } from "@prisma/client";
import type { EntryInput, JournalKind } from "./entry.js";

export type JournalStatus = "draft" | "published" | "held";
export type ActionStatus = "waiting" | "approved" | "skipped" | "expired";

export interface JournalActionRecord {
  id: string;
  entryId: string;
  position: number;
  kind: string;
  urgent: boolean;
  title: string;
  reason: string;
  approveLabel: string;
  skipLabel: string | null;
  preview: unknown;
  change: unknown;
  status: ActionStatus;
  decidedAt: Date | null;
}

export interface JournalEntryRecord {
  id: string;
  businessId: string;
  /** YYYY-MM-DD */
  date: string;
  kind: JournalKind;
  status: JournalStatus;
  title: string;
  summary: string;
  blocks: unknown;
  planRunId: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  holdNote: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  actions: JournalActionRecord[];
}

export interface ListOptions {
  /** Only this status. Left out: all of them. */
  status?: JournalStatus;
  /** Only entries dated before this day (YYYY-MM-DD), for paging back in time. */
  before?: string;
  take: number;
}

export type SaveResult = { entry: JournalEntryRecord } | { conflict: "published" };

export interface JournalStore {
  /** Saves a draft for that date. Replaces a draft or held entry for the same date; refuses to touch a published one. */
  saveDraft(businessId: string, input: EntryInput): Promise<SaveResult>;
  getEntry(id: string): Promise<JournalEntryRecord | null>;
  /** Newest date first. */
  list(businessId: string, opts: ListOptions): Promise<JournalEntryRecord[]>;
  /** Every company's entries in one status, oldest first: the team's review list. */
  listByStatus(status: JournalStatus, take: number): Promise<JournalEntryRecord[]>;
  /** The team's decision, with a note when held. Returns null when there is no such entry. */
  review(id: string, status: "published" | "held", by: string, at: Date, note?: string | null): Promise<JournalEntryRecord | null>;
  getAction(id: string): Promise<(JournalActionRecord & { businessId: string; entryStatus: JournalStatus }) | null>;
  /** Moves a waiting action to approved or skipped. Returns null when it was no longer waiting. */
  decideAction(id: string, status: "approved" | "skipped", at: Date): Promise<JournalActionRecord | null>;
}

export const dayOf = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

const ENTRY_INCLUDE = { actions: { orderBy: { position: "asc" } } } as const;
type EntryRow = Prisma.JournalEntryGetPayload<{ include: typeof ENTRY_INCLUDE }>;
type ActionRow = Prisma.JournalActionGetPayload<object>;

function toAction(a: ActionRow): JournalActionRecord {
  return { ...a, status: a.status as ActionStatus };
}

function toEntry(e: EntryRow): JournalEntryRecord {
  return {
    id: e.id,
    businessId: e.businessId,
    date: isoDay(e.date),
    kind: e.kind as JournalKind,
    status: e.status as JournalStatus,
    title: e.title,
    summary: e.summary,
    blocks: e.blocks,
    planRunId: e.planRunId,
    reviewedBy: e.reviewedBy,
    reviewedAt: e.reviewedAt,
    holdNote: e.holdNote,
    publishedAt: e.publishedAt,
    createdAt: e.createdAt,
    actions: e.actions.map(toAction),
  };
}

/** The rows a draft's For you list becomes. */
export function actionRows(input: EntryInput) {
  return input.for_you.map((a, position) => ({
    position,
    kind: a.kind,
    urgent: a.urgent,
    title: a.title,
    reason: a.reason,
    approveLabel: a.approve_label,
    skipLabel: a.skip_label,
    preview: (a.preview ?? null) as unknown,
    change: a.change as unknown,
  }));
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

export function prismaJournalStore(db: PrismaClient): JournalStore {
  return {
    async saveDraft(businessId, input) {
      return db.$transaction(async (tx) => {
        const date = dayOf(input.date);
        const old = await tx.journalEntry.findUnique({ where: { businessId_date: { businessId, date } }, select: { id: true, status: true } });
        if (old?.status === "published") return { conflict: "published" as const };
        if (old) await tx.journalEntry.delete({ where: { id: old.id } });
        const e = await tx.journalEntry.create({
          data: {
            businessId,
            date,
            kind: input.kind,
            title: input.title,
            summary: input.summary,
            blocks: json(input.blocks),
            planRunId: input.plan_run_id ?? null,
            actions: {
              create: actionRows(input).map((a) => ({
                ...a,
                preview: a.preview === null ? undefined : json(a.preview),
                change: json(a.change),
              })),
            },
          },
          include: ENTRY_INCLUDE,
        });
        return { entry: toEntry(e) };
      });
    },
    async getEntry(id) {
      const e = await db.journalEntry.findUnique({ where: { id }, include: ENTRY_INCLUDE });
      return e ? toEntry(e) : null;
    },
    async list(businessId, opts) {
      const rows = await db.journalEntry.findMany({
        where: { businessId, ...(opts.status ? { status: opts.status } : {}), ...(opts.before ? { date: { lt: dayOf(opts.before) } } : {}) },
        orderBy: { date: "desc" },
        take: opts.take,
        include: ENTRY_INCLUDE,
      });
      return rows.map(toEntry);
    },
    async listByStatus(status, take) {
      const rows = await db.journalEntry.findMany({ where: { status }, orderBy: { createdAt: "asc" }, take, include: ENTRY_INCLUDE });
      return rows.map(toEntry);
    },
    async review(id, status, by, at, note) {
      const found = await db.journalEntry.findUnique({ where: { id }, select: { id: true } });
      if (!found) return null;
      const e = await db.journalEntry.update({
        where: { id },
        data: { status, reviewedBy: by, reviewedAt: at, holdNote: status === "held" ? (note ?? null) : null, publishedAt: status === "published" ? at : null },
        include: ENTRY_INCLUDE,
      });
      return toEntry(e);
    },
    async getAction(id) {
      const a = await db.journalAction.findUnique({ where: { id }, include: { entry: { select: { businessId: true, status: true } } } });
      if (!a) return null;
      const { entry, ...rest } = a;
      return { ...toAction(rest), businessId: entry.businessId, entryStatus: entry.status as JournalStatus };
    },
    async decideAction(id, status, at) {
      const { count } = await db.journalAction.updateMany({ where: { id, status: "waiting" }, data: { status, decidedAt: at } });
      if (count === 0) return null;
      const a = await db.journalAction.findUnique({ where: { id } });
      return a ? toAction(a) : null;
    },
  };
}
