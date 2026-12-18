import type { Prisma, PrismaClient } from "@prisma/client";
import type { Candidate, Confidence, Kind } from "./channels.js";

export type LookupStatus = "queued" | "running" | "done" | "empty" | "failed";
export type CheckState = "pending" | "running" | "done";

export interface Check {
  key: string;
  label: string;
  state: CheckState;
}

export interface BusinessRecord {
  id: string;
  userId: string;
  name: string;
  presence: string | null;
}

export interface LookupRecord {
  id: string;
  businessId: string;
  userId: string;
  status: LookupStatus;
  attempt: number;
  hint: string | null;
  checks: Check[];
  createdAt: Date;
}

export interface PlaceRecord {
  id: string;
  kind: Kind;
  name: string;
  label: string;
  url: string | null;
  phone: string | null;
  source: "lookup" | "user";
  confidence: Confidence;
  checked: boolean;
  /** On the owner's list of places: set by "Looks right" and changed from Settings. */
  confirmed: boolean;
  /** The lookup that found it; null for places the owner added. */
  lookupId: string | null;
}

export interface LookupPatch {
  status?: LookupStatus;
  checks?: Check[];
  usage?: unknown;
  /** The crawl: which clue led to which place, for debugging. */
  crawl?: unknown;
  costMicros?: number;
  error?: string | null;
  startedAt?: Date;
  finishedAt?: Date;
}

export interface SupportRequestInput {
  userId: string;
  reason: string;
  channel: "email" | "phone" | "sms" | "whatsapp";
  contact: string;
  note?: string;
  step: string;
}

/** Storage for step 2: the business, its lookups, the places found and help requests. */
export interface BudgetRecord {
  /** Minor units of `currency`; null until the budget step is saved */
  weeklyCents: number | null;
  currency: string;
  requestKey: string | null;
}

export interface BusinessStore {
  getBusiness(userId: string): Promise<BusinessRecord | null>;
  getBusinessById(id: string): Promise<BusinessRecord | null>;
  /** Saves name and presence. When either changes, earlier places are removed, since they were for another search. */
  saveBusiness(userId: string, b: { name: string; presence: string; phone: string | null }): Promise<BusinessRecord>;
  /** Changes only the name, from Settings. Places stay. */
  renameBusiness(userId: string, name: string): Promise<void>;
  createLookup(businessId: string, l: { query: string; hint: string | null; attempt: number; checks: Check[] }): Promise<LookupRecord>;
  getLookup(id: string): Promise<LookupRecord | null>;
  latestLookup(businessId: string): Promise<LookupRecord | null>;
  lookupsSince(businessId: string, since: Date): Promise<number>;
  updateLookup(id: string, patch: LookupPatch): Promise<void>;
  listPlaces(businessId: string): Promise<PlaceRecord[]>;
  addPlaces(businessId: string, lookupId: string | null, places: Candidate[]): Promise<PlaceRecord[]>;
  /** Sets each place's tick. Places not listed keep theirs. */
  setChecked(businessId: string, places: { id: string; checked: boolean }[]): Promise<void>;
  /** Marks ticked places confirmed and unticked ones not. */
  confirmPlaces(businessId: string): Promise<number>;
  /** Puts places on the owner's list or takes them off (checked and confirmed together), from Settings. */
  setListed(businessId: string, ids: string[], listed: boolean): Promise<void>;
  createSupportRequest(r: SupportRequestInput): Promise<{ id: string }>;
  getBudget(userId: string): Promise<BudgetRecord | null>;
  /** Saves the weekly budget on the owner's business. */
  saveBudget(userId: string, b: { weeklyCents: number; currency: string; requestKey: string | null; at: Date }): Promise<void>;
}

function toPlace(p: {
  id: string;
  kind: string;
  name: string;
  label: string;
  url: string | null;
  phone: string | null;
  source: string;
  confidence: string;
  checked: boolean;
  confirmed: boolean;
  lookupId: string | null;
}): PlaceRecord {
  return { ...p, kind: p.kind as Kind, source: p.source as PlaceRecord["source"], confidence: p.confidence as Confidence };
}

function toLookup(l: {
  id: string;
  businessId: string;
  status: string;
  attempt: number;
  hint: string | null;
  checks: Prisma.JsonValue;
  createdAt: Date;
  business: { userId: string };
}): LookupRecord {
  return {
    id: l.id,
    businessId: l.businessId,
    userId: l.business.userId,
    status: l.status as LookupStatus,
    attempt: l.attempt,
    hint: l.hint,
    checks: Array.isArray(l.checks) ? (l.checks as unknown as Check[]) : [],
    createdAt: l.createdAt,
  };
}

const withUser = { business: { select: { userId: true } } } as const;

export function prismaBusinessStore(db: PrismaClient): BusinessStore {
  return {
    async getBusiness(userId) {
      return db.business.findUnique({ where: { userId }, select: { id: true, userId: true, name: true, presence: true } });
    },

    async getBusinessById(id) {
      return db.business.findUnique({ where: { id }, select: { id: true, userId: true, name: true, presence: true } });
    },

    async saveBusiness(userId, b) {
      return db.$transaction(async (tx) => {
        const prev = await tx.business.findUnique({ where: { userId } });
        const saved = await tx.business.upsert({
          where: { userId },
          create: { userId, ...b },
          update: b,
          select: { id: true, userId: true, name: true, presence: true },
        });
        if (prev && (prev.name !== b.name || prev.presence !== b.presence)) {
          await tx.place.deleteMany({ where: { businessId: prev.id } });
        }
        return saved;
      });
    },

    async createLookup(businessId, l) {
      const row = await db.lookup.create({
        data: { businessId, query: l.query, hint: l.hint, attempt: l.attempt, checks: l.checks as unknown as Prisma.InputJsonValue },
        include: withUser,
      });
      return toLookup(row);
    },

    async getLookup(id) {
      const row = await db.lookup.findUnique({ where: { id }, include: withUser });
      return row ? toLookup(row) : null;
    },

    async latestLookup(businessId) {
      const row = await db.lookup.findFirst({ where: { businessId }, orderBy: { createdAt: "desc" }, include: withUser });
      return row ? toLookup(row) : null;
    },

    async lookupsSince(businessId, since) {
      return db.lookup.count({ where: { businessId, createdAt: { gte: since } } });
    },

    async updateLookup(id, patch) {
      const { checks, usage, crawl, ...rest } = patch;
      await db.lookup.update({
        where: { id },
        data: {
          ...rest,
          ...(checks ? { checks: checks as unknown as Prisma.InputJsonValue } : {}),
          ...(usage !== undefined ? { usage: usage as Prisma.InputJsonValue } : {}),
          ...(crawl !== undefined ? { crawl: crawl as Prisma.InputJsonValue } : {}),
        },
      });
    },

    async listPlaces(businessId) {
      const rows = await db.place.findMany({ where: { businessId }, orderBy: { createdAt: "asc" } });
      return rows.map(toPlace);
    },

    async addPlaces(businessId, lookupId, places) {
      const rows = await db.$transaction(
        places.map((p) =>
          db.place.create({
            data: {
              businessId,
              lookupId,
              kind: p.kind,
              name: p.name,
              label: p.label,
              url: p.url ?? null,
              phone: p.phone ?? null,
              source: lookupId ? "lookup" : "user",
              confidence: p.confidence,
              checked: p.checked ?? p.confidence !== "low",
            },
          }),
        ),
      );
      return rows.map(toPlace);
    },

    async setChecked(businessId, places) {
      await db.$transaction(
        places.map((p) => db.place.updateMany({ where: { id: p.id, businessId }, data: { checked: p.checked } })),
      );
    },

    async renameBusiness(userId, name) {
      await db.business.update({ where: { userId }, data: { name } });
    },

    async setListed(businessId, ids, listed) {
      await db.place.updateMany({ where: { businessId, id: { in: ids } }, data: { checked: listed, confirmed: listed } });
    },

    async confirmPlaces(businessId) {
      const [yes] = await db.$transaction([
        db.place.updateMany({ where: { businessId, checked: true }, data: { confirmed: true } }),
        db.place.updateMany({ where: { businessId, checked: false }, data: { confirmed: false } }),
      ]);
      return yes.count;
    },

    async createSupportRequest(r) {
      return db.supportRequest.create({
        data: { userId: r.userId, reason: r.reason, channel: r.channel, contact: r.contact, note: r.note, step: r.step as never },
        select: { id: true },
      });
    },

    async getBudget(userId) {
      const b = await db.business.findUnique({
        where: { userId },
        select: { weeklyBudgetCents: true, currency: true, budgetRequestKey: true },
      });
      return b ? { weeklyCents: b.weeklyBudgetCents, currency: b.currency, requestKey: b.budgetRequestKey } : null;
    },

    async saveBudget(userId, b) {
      await db.business.update({
        where: { userId },
        data: { weeklyBudgetCents: b.weeklyCents, currency: b.currency, budgetRequestKey: b.requestKey, budgetSavedAt: b.at },
      });
    },
  };
}
