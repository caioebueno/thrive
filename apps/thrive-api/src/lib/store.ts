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

    async findMe(userId) {
      return db.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, step: true, business: { select: { id: true, name: true } } },
      });
    },
  };
}
