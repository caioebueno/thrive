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
  /** The confirmed match's website, from "Find your business". Seeds "where you sell". */
  website?: string | null;
  /** Instagram and Facebook profile links of the confirmed match. */
  socials?: BusinessSocials | null;
  /** Set once the owner confirmed which business is theirs. */
  identifiedAt?: Date | null;
}

export interface BusinessSocials {
  instagram: string | null;
  facebook: string | null;
  maps_url: string | null;
}

/** What "Find your business" shows about the owner's business once it is confirmed. */
export interface IdentityRecord {
  name: string;
  description: string | null;
  city: string | null;
  category: string | null;
  website: string | null;
  phone: string | null;
  logoUrl: string | null;
  socials: BusinessSocials | null;
  identifiedAt: Date | null;
}

/** One match from "Find your business". */
export interface IdentifyCandidate {
  id: string;
  name: string;
  category: string | null;
  city: string | null;
  website: string | null;
  /** Profile links, not handles. */
  instagram: string | null;
  facebook: string | null;
  phone: string | null;
  maps_url: string | null;
  logo_url: string | null;
  confidence: Confidence;
  evidence: { source: string; matched: string[] }[];
}

export interface IdentifyRecord {
  id: string;
  userId: string;
  name: string;
  description: string;
  city: string | null;
  /** "How do customers find you?" */
  foundAt: string | null;
  attempt: number;
  status: LookupStatus;
  candidates: IdentifyCandidate[];
  chosenId: string | null;
  rejectedAt: Date | null;
  createdAt: Date;
}

export interface IdentifyPatch {
  status?: LookupStatus;
  candidates?: IdentifyCandidate[];
  chosenId?: string | null;
  rejectedAt?: Date | null;
  usage?: unknown;
  costMicros?: number;
  error?: string | null;
  startedAt?: Date;
  finishedAt?: Date;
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
  /** The name they gave, when they asked from "Let's set this up together". */
  name?: string;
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
  /** The owner's business as "Find your business" confirmed it; null before there is a business. */
  getIdentity(userId: string): Promise<IdentityRecord | null>;
  /**
   * Saves the match the owner confirmed (and what they typed) on their business, creating it if needed.
   * When the name changes, earlier places are removed, since they were for another business.
   */
  saveIdentity(userId: string, i: Omit<IdentityRecord, "identifiedAt"> & { at: Date }): Promise<BusinessRecord>;
  createIdentify(userId: string, i: { name: string; description: string; city: string | null; foundAt: string | null; attempt: number }): Promise<IdentifyRecord>;
  getIdentify(id: string): Promise<IdentifyRecord | null>;
  latestIdentify(userId: string): Promise<IdentifyRecord | null>;
  /** The owner's last searches, newest first. */
  recentIdentifies(userId: string, limit: number): Promise<IdentifyRecord[]>;
  identifiesSince(userId: string, since: Date): Promise<number>;
  updateIdentify(id: string, patch: IdentifyPatch): Promise<void>;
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

/** Columns that make a BusinessRecord. */
const businessSelect = {
  id: true,
  userId: true,
  name: true,
  presence: true,
  website: true,
  socials: true,
  identifiedAt: true,
} as const;

function toBusiness(b: {
  id: string;
  userId: string;
  name: string;
  presence: string | null;
  website: string | null;
  socials: Prisma.JsonValue;
  identifiedAt: Date | null;
}): BusinessRecord {
  return { ...b, socials: toSocials(b.socials) };
}

export function toSocials(v: unknown): BusinessSocials | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" && x ? x : null);
  return { instagram: str(o.instagram), facebook: str(o.facebook), maps_url: str(o.maps_url) };
}

function toIdentify(r: {
  id: string;
  userId: string;
  name: string;
  description: string;
  city: string | null;
  foundAt: string | null;
  attempt: number;
  status: string;
  candidates: Prisma.JsonValue;
  chosenId: string | null;
  rejectedAt: Date | null;
  createdAt: Date;
}): IdentifyRecord {
  return {
    id: r.id,
    userId: r.userId,
    name: r.name,
    description: r.description,
    city: r.city,
    foundAt: r.foundAt,
    attempt: r.attempt,
    status: r.status as LookupStatus,
    candidates: Array.isArray(r.candidates) ? (r.candidates as unknown as IdentifyCandidate[]) : [],
    chosenId: r.chosenId,
    rejectedAt: r.rejectedAt,
    createdAt: r.createdAt,
  };
}

export function prismaBusinessStore(db: PrismaClient): BusinessStore {
  return {
    async getBusiness(userId) {
      const b = await db.business.findUnique({ where: { userId }, select: businessSelect });
      return b ? toBusiness(b) : null;
    },

    async getBusinessById(id) {
      const b = await db.business.findUnique({ where: { id }, select: businessSelect });
      return b ? toBusiness(b) : null;
    },

    async getIdentity(userId) {
      const b = await db.business.findUnique({
        where: { userId },
        select: { name: true, description: true, city: true, category: true, website: true, phone: true, logoUrl: true, socials: true, identifiedAt: true },
      });
      return b ? { ...b, socials: toSocials(b.socials) } : null;
    },

    async saveIdentity(userId, i) {
      return db.$transaction(async (tx) => {
        const prev = await tx.business.findUnique({ where: { userId } });
        const data = {
          name: i.name,
          description: i.description,
          city: i.city,
          category: i.category,
          website: i.website,
          phone: i.phone,
          logoUrl: i.logoUrl,
          socials: (i.socials ?? undefined) as Prisma.InputJsonValue | undefined,
          identifiedAt: i.at,
        };
        const saved = await tx.business.upsert({ where: { userId }, create: { userId, ...data }, update: data, select: businessSelect });
        if (prev && prev.name !== i.name) await tx.place.deleteMany({ where: { businessId: prev.id } });
        return toBusiness(saved);
      });
    },

    async createIdentify(userId, i) {
      return toIdentify(await db.businessIdentify.create({ data: { userId, ...i } }));
    },

    async getIdentify(id) {
      const r = await db.businessIdentify.findUnique({ where: { id } });
      return r ? toIdentify(r) : null;
    },

    async latestIdentify(userId) {
      const r = await db.businessIdentify.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } });
      return r ? toIdentify(r) : null;
    },

    async recentIdentifies(userId, limit) {
      const rows = await db.businessIdentify.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: limit });
      return rows.map(toIdentify);
    },

    async identifiesSince(userId, since) {
      return db.businessIdentify.count({ where: { userId, createdAt: { gte: since } } });
    },

    async updateIdentify(id, patch) {
      const { candidates, usage, ...rest } = patch;
      await db.businessIdentify.update({
        where: { id },
        data: {
          ...rest,
          ...(candidates ? { candidates: candidates as unknown as Prisma.InputJsonValue } : {}),
          ...(usage !== undefined ? { usage: usage as Prisma.InputJsonValue } : {}),
        },
      });
    },

    async saveBusiness(userId, b) {
      return db.$transaction(async (tx) => {
        const prev = await tx.business.findUnique({ where: { userId } });
        const saved = await tx.business.upsert({
          where: { userId },
          create: { userId, ...b },
          update: b,
          select: businessSelect,
        });
        if (prev && (prev.name !== b.name || prev.presence !== b.presence)) {
          await tx.place.deleteMany({ where: { businessId: prev.id } });
        }
        return toBusiness(saved);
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
        data: { userId: r.userId, name: r.name, reason: r.reason, channel: r.channel, contact: r.contact, note: r.note, step: r.step as never },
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
