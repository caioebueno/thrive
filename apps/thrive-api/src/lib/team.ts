import type { FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { ApiError } from "./errors.js";
import type { Step } from "./onboarding.js";

/**
 * Team sign-in links live in the MagicLink table under "team:<email>", so they never match an owner's
 * address and the owner verify route can refuse them.
 */
export const TEAM_LINK_PREFIX = "team:";

export const TEAM_COOKIE = "thrive_team";
const TEAM_MAX_AGE_S = 60 * 60 * 12;

export function setTeamSession(reply: FastifyReply, email: string): void {
  reply.setCookie(TEAM_COOKIE, email, {
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    signed: true,
    maxAge: TEAM_MAX_AGE_S,
  });
}

export function clearTeamSession(reply: FastifyReply): void {
  reply.clearCookie(TEAM_COOKIE, { path: "/" });
}

/** The signed-in staff email. Checked against the list on every request, so taking someone off it signs them out. */
export function requireTeam(req: FastifyRequest, allowed: string[]): string {
  const raw = req.cookies[TEAM_COOKIE];
  const result = raw ? req.unsignCookie(raw) : null;
  const email = result?.valid ? result.value : null;
  if (!email || !allowed.includes(email)) throw new ApiError(401, "not_signed_in", "Sign in to the team area to continue.");
  return email;
}

export interface CompanyRow {
  userId: string;
  businessId: string | null;
  name: string | null;
  ownerEmail: string;
  step: Step;
  signedUpAt: Date;
  lastLoginAt: Date | null;
  pageName: string | null;
  adAccountName: string | null;
  weeklyBudgetCents: number | null;
  currency: string | null;
  placesKept: number;
  lastLookupAt: Date | null;
  lastLookupStatus: string | null;
}

export type CompanySort = "newest" | "name" | "active";

export interface TeamStore {
  /** Every owner account, with its business if it has one. `q` matches the business name or the owner's email. */
  listCompanies(opts: { q: string | null; sort: CompanySort; skip: number; take: number }): Promise<CompanyRow[]>;
}

export function prismaTeamStore(db: PrismaClient): TeamStore {
  return {
    async listCompanies({ q, sort, skip, take }) {
      const where = q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" as const } },
              { business: { name: { contains: q, mode: "insensitive" as const } } },
            ],
          }
        : {};
      const orderBy =
        sort === "name"
          ? [{ business: { name: "asc" as const } }, { createdAt: "desc" as const }]
          : sort === "active"
            ? [{ lastLoginAt: { sort: "desc" as const, nulls: "last" as const } }]
            : [{ createdAt: "desc" as const }];
      const rows = await db.user.findMany({
        where,
        orderBy,
        skip,
        take,
        select: {
          id: true,
          email: true,
          step: true,
          createdAt: true,
          lastLoginAt: true,
          metaConnection: { select: { pageName: true, adAccountName: true } },
          business: {
            select: {
              id: true,
              name: true,
              weeklyBudgetCents: true,
              currency: true,
              _count: { select: { places: { where: { confirmed: true } } } },
              lookups: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, status: true } },
            },
          },
        },
      });
      return rows.map((u) => ({
        userId: u.id,
        businessId: u.business?.id ?? null,
        name: u.business?.name ?? null,
        ownerEmail: u.email,
        step: u.step as Step,
        signedUpAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        pageName: u.metaConnection?.pageName ?? null,
        adAccountName: u.metaConnection?.adAccountName ?? null,
        weeklyBudgetCents: u.business?.weeklyBudgetCents ?? null,
        currency: u.business?.weeklyBudgetCents != null ? u.business.currency : null,
        placesKept: u.business?._count.places ?? 0,
        lastLookupAt: u.business?.lookups[0]?.createdAt ?? null,
        lastLookupStatus: u.business?.lookups[0]?.status ?? null,
      }));
    },
  };
}
