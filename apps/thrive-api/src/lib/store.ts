import { PrismaClient } from "@prisma/client";
import type { Step } from "./onboarding.js";

export interface LinkRecord {
  id: string;
  email: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface UserRecord {
  id: string;
  email: string;
  step: Step;
}

export interface ConnectionRecord {
  metaUserId: string;
  accessTokenEnc: string;
  adAccountId: string | null;
  adAccountName: string | null;
  /** ISO 4217 code of the chosen ad account; null until one is picked. */
  adAccountCurrency: string | null;
  pageId: string | null;
  pageName: string | null;
}

export interface MeRecord extends UserRecord {
  business: { id: string; name: string } | null;
}

/** Everything the auth routes need from the database, so tests can swap in memory. */
export interface AuthStore {
  /** Creation times of links sent to this email since `since`, oldest first. */
  linkTimesSince(email: string, since: Date): Promise<Date[]>;
  createLink(link: { email: string; tokenHash: string; expiresAt: Date }): Promise<void>;
  userExists(email: string): Promise<boolean>;
  findLink(tokenHash: string): Promise<LinkRecord | null>;
  /** Marks this link and every other unused link for the email as used, creates the user if new, records the login. */
  consumeLink(linkId: string, email: string, now: Date): Promise<UserRecord>;
  findMe(userId: string): Promise<MeRecord | null>;
  /** Marks a team sign-in link (and every other unused one for that address) used. Creates no user. */
  useTeamLink(linkId: string, email: string, now: Date): Promise<void>;

  getStep(userId: string): Promise<Step | null>;
  setStep(userId: string, step: Step): Promise<void>;
  getConnection(userId: string): Promise<ConnectionRecord | null>;
  /** Saves a new Facebook connection (replacing any earlier one) and clears the old ad account and page choice. */
  saveConnection(
    userId: string,
    c: { metaUserId: string; accessTokenEnc: string; tokenExpiresAt: Date | null; scopes: string[] },
  ): Promise<void>;
  saveSelection(
    userId: string,
    s: { adAccountId: string; adAccountName: string; adAccountCurrency: string; pageId: string; pageName: string },
  ): Promise<void>;
  deleteConnection(userId: string): Promise<void>;
}

export function prismaStore(db: PrismaClient): AuthStore {
  return {
    async linkTimesSince(email, since) {
      const rows = await db.magicLink.findMany({
        where: { email, createdAt: { gte: since } },
        select: { createdAt: true },
        orderBy: { createdAt: "asc" },
      });
      return rows.map((r) => r.createdAt);
    },

    async createLink(link) {
      await db.magicLink.create({ data: link });
    },

    async userExists(email) {
      return (await db.user.count({ where: { email } })) > 0;
    },

    async findLink(tokenHash) {
      return db.magicLink.findUnique({
        where: { tokenHash },
        select: { id: true, email: true, expiresAt: true, usedAt: true },
      });
    },

    async consumeLink(linkId, email, now) {
      return db.$transaction(async (tx) => {
        const user = await tx.user.upsert({
          where: { email },
          create: { email, lastLoginAt: now },
          update: { lastLoginAt: now },
          select: { id: true, email: true, step: true },
        });
        await tx.magicLink.update({ where: { id: linkId }, data: { usedAt: now, userId: user.id } });
        await tx.magicLink.updateMany({ where: { email, usedAt: null }, data: { usedAt: now } });
        return user;
      });
    },

    async useTeamLink(linkId, email, now) {
      await db.$transaction([
        db.magicLink.update({ where: { id: linkId }, data: { usedAt: now } }),
        db.magicLink.updateMany({ where: { email, usedAt: null }, data: { usedAt: now } }),
      ]);
    },

    async findMe(userId) {
      return db.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, step: true, business: { select: { id: true, name: true } } },
      });
    },

    async getStep(userId) {
      return (await db.user.findUnique({ where: { id: userId }, select: { step: true } }))?.step ?? null;
    },

    async setStep(userId, step) {
      await db.user.update({ where: { id: userId }, data: { step } });
    },

    async getConnection(userId) {
      return db.metaConnection.findUnique({
        where: { userId },
        select: {
          metaUserId: true,
          accessTokenEnc: true,
          adAccountId: true,
          adAccountName: true,
          adAccountCurrency: true,
          pageId: true,
          pageName: true,
        },
      });
    },

    async saveConnection(userId, c) {
      const data = { ...c, adAccountId: null, adAccountName: null, adAccountCurrency: null, pageId: null, pageName: null };
      await db.metaConnection.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    },

    async saveSelection(userId, sel) {
      await db.metaConnection.update({ where: { userId }, data: sel });
    },

    async deleteConnection(userId) {
      await db.metaConnection.deleteMany({ where: { userId } });
    },
  };
}
