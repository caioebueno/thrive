import type { FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import { findMember, type TeamMember, type TeamRole } from "./access.js";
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

/**
 * The signed-in team member, if their role is one of `roles`. Checked against the roster on every request,
 * so taking someone off it (or changing TEAM_ADMIN_EMAIL) signs them out at once.
 */
export function requireTeam(req: FastifyRequest, roster: TeamMember[], roles: readonly TeamRole[]): TeamMember {
  const raw = req.cookies[TEAM_COOKIE];
  const result = raw ? req.unsignCookie(raw) : null;
  const member = result?.valid && result.value ? findMember(roster, result.value) : null;
  if (!member) throw new ApiError(401, "not_signed_in", "Sign in to the team area to continue.");
  if (!roles.includes(member.role)) throw new ApiError(403, "not_allowed", "Your team role can't open this.");
  return member;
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
/** done: finished setup (step ready); setup: still in it. */
export type CompanyFilter = "all" | "done" | "setup";

export interface CompanyPlace {
  id: string;
  kind: string;
  name: string;
  label: string;
  url: string | null;
  phone: string | null;
  source: "lookup" | "user";
  confidence: string;
  confirmed: boolean;
}

export interface CompanyRun {
  id: string;
  status: string;
  attempt: number;
  query: string;
  hint: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  costMicros: number | null;
  pagesRead: number | null;
  searches: number | null;
  stoppedBy: string | null;
  error: string | null;
  /** Facts and assets the run's facts step saved. */
  factsFound: number | null;
  assetsFound: number | null;
}

export interface CompanyDetail extends CompanyRow {
  /** When the owner last changed their business answers. */
  businessUpdatedAt: Date | null;
  phone: string | null;
  presence: string | null;
  userNotes: string | null;
  places: CompanyPlace[];
  runs: CompanyRun[];
}

/** Reads pages and searches out of a lookup's stored crawl and usage, without its steps. */
export function runCounts(
  crawl: unknown,
  usage: unknown,
): { pagesRead: number | null; searches: number | null; stoppedBy: string | null; factsFound: number | null; assetsFound: number | null } {
  const c = (crawl && typeof crawl === "object" ? crawl : {}) as { pages_read?: unknown; stopped_by?: unknown; facts?: unknown; assets?: unknown };
  const u = (usage && typeof usage === "object" ? usage : {}) as { web_search_requests?: unknown };
  return {
    pagesRead: typeof c.pages_read === "number" ? c.pages_read : null,
    searches: typeof u.web_search_requests === "number" ? u.web_search_requests : null,
    stoppedBy: typeof c.stopped_by === "string" ? c.stopped_by : null,
    factsFound: typeof c.facts === "number" ? c.facts : null,
    assetsFound: typeof c.assets === "number" ? c.assets : null,
  };
}

export interface TeamStore {
  /** Every owner account, with its business if it has one. `q` matches the business name or the owner's email. */
  listCompanies(opts: { q: string | null; sort: CompanySort; filter: CompanyFilter; skip: number; take: number }): Promise<CompanyRow[]>;
  /** How many accounts match `q`, in all and with setup done. */
  countCompanies(q: string | null): Promise<{ all: number; done: number }>;
  /** One owner account by user id, or null. */
  getCompany(userId: string): Promise<CompanyDetail | null>;
  /**
   * Deletes every owner account and everything under it (Meta connection, business, places, lookups, budget,
   * setup, support requests) and every sign-in link. Only reachable off production; see canResetData.
   */
  resetData(): Promise<{ accounts: number }>;
}

export function prismaTeamStore(db: PrismaClient): TeamStore {
  return {
    async resetData() {
      // Every other table hangs off User with onDelete: Cascade; sign-in links may have no user, so they go first.
      const [, users] = await db.$transaction([db.magicLink.deleteMany({}), db.user.deleteMany({})]);
      return { accounts: users.count };
    },
    async listCompanies({ q, sort, filter, skip, take }) {
      const where = {
        ...search(q),
        ...(filter === "done" ? { step: "ready" as const } : filter === "setup" ? { step: { not: "ready" as const } } : {}),
      };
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
        select: ROW_SELECT,
      });
      return rows.map(toRow);
    },

    async countCompanies(q) {
      const [all, done] = await Promise.all([
        db.user.count({ where: search(q) }),
        db.user.count({ where: { ...search(q), step: "ready" } }),
      ]);
      return { all, done };
    },

    async getCompany(userId) {
      const u = await db.user.findUnique({
        where: { id: userId },
        select: {
          ...ROW_SELECT,
          business: {
            select: {
              ...ROW_SELECT.business.select,
              phone: true,
              presence: true,
              userNotes: true,
              updatedAt: true,
              places: {
                orderBy: { createdAt: "asc" },
                select: { id: true, kind: true, name: true, label: true, url: true, phone: true, source: true, confidence: true, confirmed: true },
              },
            },
          },
        },
      });
      if (!u) return null;
      const lookups = u.business
        ? await db.lookup.findMany({
            where: { businessId: u.business.id },
            orderBy: { createdAt: "desc" },
            take: 50,
            select: {
              id: true, status: true, attempt: true, query: true, hint: true, createdAt: true, startedAt: true,
              finishedAt: true, costMicros: true, crawl: true, usage: true, error: true,
            },
          })
        : [];
      return {
        ...toRow(u),
        businessUpdatedAt: u.business?.updatedAt ?? null,
        phone: u.business?.phone ?? null,
        presence: u.business?.presence ?? null,
        userNotes: u.business?.userNotes ?? null,
        places: (u.business?.places ?? []).map((p) => ({ ...p, source: p.source as "lookup" | "user", confidence: String(p.confidence) })),
        runs: lookups.map(({ crawl, usage, ...l }) => ({ ...l, status: String(l.status), ...runCounts(crawl, usage) })),
      };
    },
  };
}

function search(q: string | null) {
  return q
    ? {
        OR: [
          { email: { contains: q, mode: "insensitive" as const } },
          { business: { name: { contains: q, mode: "insensitive" as const } } },
        ],
      }
    : {};
}

const ROW_SELECT = {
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
      lookups: { orderBy: { createdAt: "desc" as const }, take: 1, select: { createdAt: true, status: true } },
    },
  },
};

type RowUser = {
  id: string;
  email: string;
  step: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  metaConnection: { pageName: string | null; adAccountName: string | null } | null;
  business: {
    id: string;
    name: string;
    weeklyBudgetCents: number | null;
    currency: string;
    _count: { places: number };
    lookups: { createdAt: Date; status: string }[];
  } | null;
};

function toRow(u: RowUser): CompanyRow {
  return {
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
  };
}
