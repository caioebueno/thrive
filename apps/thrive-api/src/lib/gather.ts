import type { Prisma, PrismaClient } from "@prisma/client";
import type { FactInput, FactRecord, FactSourceName, FactValue } from "./facts.js";

// Storage for what we gather about a business: facts, assets (links only), Meta reads and past ads.
// Only parsed data goes in: never page HTML or raw Graph responses.

export type AssetKind = "photo" | "video" | "logo";

export interface AssetInput {
  kind: AssetKind;
  url: string;
  pageUrl?: string | null;
  description?: string | null;
}

export interface AssetRecord extends AssetInput {
  id: string;
  source: FactSourceName;
  createdAt: Date;
}

export type MetaReadStatus = "queued" | "running" | "done" | "failed";

export interface MetaReadRecord {
  id: string;
  businessId: string;
  userId: string;
  status: MetaReadStatus;
  trigger: string;
  adAccounts: number | null;
  ads: number | null;
  monthRows: number | null;
  stoppedBy: string | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

export interface MetaReadPatch {
  status?: MetaReadStatus;
  adAccounts?: number;
  ads?: number;
  monthRows?: number;
  stoppedBy?: string | null;
  error?: string | null;
  startedAt?: Date;
  finishedAt?: Date;
}

/** One ad, one month. */
export interface PastAdRow {
  adAccountId: string;
  adAccountName: string;
  currency: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  adId: string;
  adName: string;
  objective: string | null;
  status: string | null;
  creativeTitle: string | null;
  creativeBody: string | null;
  creativeLinkUrl: string | null;
  thumbnailUrl: string | null;
  /** First day of the month, UTC. */
  month: Date;
  spendCents: number;
  impressions: number;
  clicks: number;
  sales: number;
  signUps: number;
  calls: number;
  messages: number;
}

/** The run that found a fact or asset. */
export interface GatherRun {
  lookupId?: string;
  metaReadId?: string;
  socialReadId?: string;
}

export type SocialReadStatus = MetaReadStatus;

export interface SocialReadRecord {
  id: string;
  businessId: string;
  status: SocialReadStatus;
  trigger: string;
  accounts: number | null;
  posts: number | null;
  credits: number | null;
  stoppedBy: string | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

export interface SocialReadPatch {
  status?: SocialReadStatus;
  accounts?: number;
  posts?: number;
  credits?: number;
  stoppedBy?: string | null;
  error?: string | null;
  startedAt?: Date;
  finishedAt?: Date;
}

/** A public social account of the business, as last read. */
export interface SocialAccountRow {
  network: string;
  handle: string;
  url: string;
  name: string | null;
  bio: string | null;
  followers: number | null;
  postsCount: number | null;
  postsRead: number;
  /** How we found it: "website", "lookup", "linked from instagram @x". */
  foundFrom: string;
  /** read, not_found, failed or skipped (credit cap). */
  status: string;
}

export interface GatherStore {
  /**
   * Saves facts from one source. Earlier facts of the same source and key are marked replaced, so the newest
   * value counts and the old ones stay as history.
   */
  saveFacts(
    businessId: string,
    source: Exclude<FactSourceName, "owner">,
    run: GatherRun,
    facts: FactInput[],
  ): Promise<number>;
  listFacts(businessId: string): Promise<FactRecord[]>;
  /** Adds assets not seen before (by URL). Returns how many were new. */
  addAssets(businessId: string, source: Exclude<FactSourceName, "owner">, run: GatherRun, assets: AssetInput[]): Promise<number>;
  listAssets(businessId: string): Promise<AssetRecord[]>;
  createMetaRead(businessId: string, trigger: string): Promise<MetaReadRecord>;
  getMetaRead(id: string): Promise<MetaReadRecord | null>;
  latestMetaRead(businessId: string): Promise<MetaReadRecord | null>;
  listMetaReads(businessId: string, take: number): Promise<MetaReadRecord[]>;
  updateMetaRead(id: string, patch: MetaReadPatch): Promise<void>;
  /** Replaces every past-ad row of the business with these, read by one Meta read. */
  replacePastAds(businessId: string, metaReadId: string, rows: PastAdRow[]): Promise<void>;
  listPastAds(businessId: string): Promise<PastAdRow[]>;
  createSocialRead(businessId: string, trigger: string): Promise<SocialReadRecord>;
  getSocialRead(id: string): Promise<SocialReadRecord | null>;
  latestSocialRead(businessId: string): Promise<SocialReadRecord | null>;
  listSocialReads(businessId: string, take: number): Promise<SocialReadRecord[]>;
  updateSocialRead(id: string, patch: SocialReadPatch): Promise<void>;
  /** Replaces the business's social accounts with these, found by one social read. */
  replaceSocialAccounts(businessId: string, socialReadId: string, rows: SocialAccountRow[]): Promise<void>;
  listSocialAccounts(businessId: string): Promise<SocialAccountRow[]>;
}

const READ_SELECT = {
  id: true,
  businessId: true,
  status: true,
  trigger: true,
  adAccounts: true,
  ads: true,
  monthRows: true,
  stoppedBy: true,
  error: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  business: { select: { userId: true } },
} as const;

const SOCIAL_SELECT = {
  id: true,
  businessId: true,
  status: true,
  trigger: true,
  accounts: true,
  posts: true,
  credits: true,
  stoppedBy: true,
  error: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
} as const;

type ReadRow = Prisma.MetaReadGetPayload<{ select: typeof READ_SELECT }>;

function toRead(r: ReadRow): MetaReadRecord {
  const { business, ...rest } = r;
  return { ...rest, userId: business.userId };
}

export function prismaGatherStore(db: PrismaClient): GatherStore {
  return {
    async saveFacts(businessId, source, run, facts) {
      if (!facts.length) return 0;
      const now = new Date();
      await db.$transaction([
        db.fact.updateMany({
          where: { businessId, source, key: { in: facts.map((f) => f.key) }, replacedAt: null },
          data: { replacedAt: now },
        }),
        db.fact.createMany({
          data: facts.map((f) => ({
            businessId,
            source,
            key: f.key,
            value: f.value as Prisma.InputJsonValue,
            confidence: f.confidence,
            sourceUrl: f.sourceUrl ?? null,
            evidence: f.evidence ?? null,
            lookupId: run.lookupId ?? null,
            metaReadId: run.metaReadId ?? null,
            socialReadId: run.socialReadId ?? null,
            observedAt: now,
          })),
        }),
      ]);
      return facts.length;
    },

    async listFacts(businessId) {
      const rows = await db.fact.findMany({ where: { businessId }, orderBy: [{ key: "asc" }, { observedAt: "desc" }], take: 500 });
      return rows.map((r) => ({
        id: r.id,
        key: r.key,
        value: r.value as FactValue,
        confidence: r.confidence,
        source: r.source,
        sourceUrl: r.sourceUrl,
        evidence: r.evidence,
        lookupId: r.lookupId,
        metaReadId: r.metaReadId,
        observedAt: r.observedAt,
        replacedAt: r.replacedAt,
      }));
    },

    async addAssets(businessId, source, run, assets) {
      if (!assets.length) return 0;
      const res = await db.asset.createMany({
        data: assets.map((a) => ({
          businessId,
          source,
          kind: a.kind,
          url: a.url,
          pageUrl: a.pageUrl ?? null,
          description: a.description ?? null,
          lookupId: run.lookupId ?? null,
          metaReadId: run.metaReadId ?? null,
          socialReadId: run.socialReadId ?? null,
        })),
        skipDuplicates: true,
      });
      return res.count;
    },

    async listAssets(businessId) {
      const rows = await db.asset.findMany({ where: { businessId }, orderBy: { createdAt: "asc" }, take: 200 });
      return rows.map((r) => ({ id: r.id, kind: r.kind, url: r.url, pageUrl: r.pageUrl, description: r.description, source: r.source, createdAt: r.createdAt }));
    },

    async createMetaRead(businessId, trigger) {
      return toRead(await db.metaRead.create({ data: { businessId, trigger }, select: READ_SELECT }));
    },

    async getMetaRead(id) {
      const r = await db.metaRead.findUnique({ where: { id }, select: READ_SELECT });
      return r ? toRead(r) : null;
    },

    async latestMetaRead(businessId) {
      const r = await db.metaRead.findFirst({ where: { businessId }, orderBy: { createdAt: "desc" }, select: READ_SELECT });
      return r ? toRead(r) : null;
    },

    async listMetaReads(businessId, take) {
      const rows = await db.metaRead.findMany({ where: { businessId }, orderBy: { createdAt: "desc" }, take, select: READ_SELECT });
      return rows.map(toRead);
    },

    async updateMetaRead(id, patch) {
      await db.metaRead.update({ where: { id }, data: patch });
    },

    async replacePastAds(businessId, metaReadId, rows) {
      await db.$transaction([
        db.pastAd.deleteMany({ where: { businessId } }),
        db.pastAd.createMany({ data: rows.map((r) => ({ ...r, businessId, metaReadId })), skipDuplicates: true }),
      ]);
    },

    async listPastAds(businessId) {
      const rows = await db.pastAd.findMany({ where: { businessId }, orderBy: [{ month: "desc" }, { adId: "asc" }], take: 5000 });
      return rows.map(({ id: _id, businessId: _b, metaReadId: _m, createdAt: _c, ...r }) => r);
    },

    async createSocialRead(businessId, trigger) {
      return db.socialRead.create({ data: { businessId, trigger }, select: SOCIAL_SELECT });
    },

    async getSocialRead(id) {
      return db.socialRead.findUnique({ where: { id }, select: SOCIAL_SELECT });
    },

    async latestSocialRead(businessId) {
      return db.socialRead.findFirst({ where: { businessId }, orderBy: { createdAt: "desc" }, select: SOCIAL_SELECT });
    },

    async listSocialReads(businessId, take) {
      return db.socialRead.findMany({ where: { businessId }, orderBy: { createdAt: "desc" }, take, select: SOCIAL_SELECT });
    },

    async updateSocialRead(id, patch) {
      await db.socialRead.update({ where: { id }, data: patch });
    },

    async replaceSocialAccounts(businessId, socialReadId, rows) {
      await db.$transaction([
        db.socialAccount.deleteMany({ where: { businessId } }),
        db.socialAccount.createMany({ data: rows.map((r) => ({ ...r, businessId, socialReadId })) }),
      ]);
    },

    async listSocialAccounts(businessId) {
      const rows = await db.socialAccount.findMany({ where: { businessId }, orderBy: [{ network: "asc" }, { handle: "asc" }], take: 100 });
      return rows.map(({ id: _id, businessId: _b, socialReadId: _s, createdAt: _c, ...r }) => r);
    },
  };
}
