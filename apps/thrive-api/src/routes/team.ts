import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { randomToken, sha256 } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { canResetData, findMember, type TeamRole } from "../lib/access.js";
import { clearTeamSession, requireTeam, setTeamSession, TEAM_LINK_PREFIX, type CompanyDetail, type CompanyFilter, type CompanyRow, type CompanySort } from "../lib/team.js";

const LINK_TTL_MS = 15 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000;
const HOURLY_MAX = 5;
const PAGE_SIZE = 50;

const EmailBody = z.object({ email: z.string().trim().toLowerCase().email() });
const CompaniesQuery = z.object({
  q: z.string().trim().max(120).optional(),
  sort: z.enum(["newest", "name", "active"]).default("newest"),
  filter: z.enum(["all", "done", "setup"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

const ipLimit = {
  rateLimit: {
    max: 10,
    timeWindow: "1 minute",
    errorResponseBuilder: (_req: FastifyRequest, ctx: { ttl: number }) =>
      new ApiError(429, "rate_limited", "Too many tries. Wait a minute, then try again.", undefined, {
        retry_after: Math.max(1, Math.ceil(ctx.ttl / 1000)),
      }),
  },
};

/**
 * Thrive's team area: staff sign in with an emailed link (only team members, today the one TEAM_ADMIN_EMAIL, get one)
 * and see every company. Owners' sessions don't open it, and team links don't open owner accounts.
 */
export const teamRoutes: FastifyPluginAsync = async (app) => {
  const { store } = app.deps;
  // Team links and redirects go to the thrive-team app, which forwards /api/* here so the cookie is first-party.
  const teamUrl = () => app.deps.teamWebUrl;
  const now = () => app.deps.now?.() ?? new Date();
  const roster = () => app.deps.teamMembers;
  // Roles each route accepts. Only admin exists today; a future read-only role would be added to the reads.
  const READ: readonly TeamRole[] = ["admin"];
  const ADMIN: readonly TeamRole[] = ["admin"];
  const isMember = (email: string) => findMember(roster(), email) !== null;

  // Same answer for every address, so the list of staff emails can't be probed.
  app.post("/team/auth/login", { config: ipLimit }, async (req, reply) => {
    const parsed = EmailBody.safeParse(req.body);
    if (!parsed.success) throw new ApiError(422, "invalid_email", "Check your email address, like name@thrive.com.", "email");
    const email = parsed.data.email;
    const mailer = app.deps.mailer;
    if (!mailer) throw new ApiError(503, "not_configured", "Email isn't set up on the server yet.", undefined, { key: "RESEND_API_KEY" });

    if (!isMember(email)) {
      req.log.warn({ team: "login_refused" }, "team sign-in asked for an address that is not a team member");
      return reply.status(202).send({ sent: true });
    }

    const key = `${TEAM_LINK_PREFIX}${email}`;
    const t = now();
    const recent = await store.linkTimesSince(key, new Date(t.getTime() - 60 * 60 * 1000));
    const last = recent.at(-1);
    if ((last && t.getTime() - last.getTime() < MIN_GAP_MS) || recent.length >= HOURLY_MAX) {
      // Quietly skip: a refusal here would tell a stranger the address is on the list.
      return reply.status(202).send({ sent: true });
    }

    const token = randomToken();
    await store.createLink({ email: key, tokenHash: sha256(token), expiresAt: new Date(t.getTime() + LINK_TTL_MS) });
    const link = `${teamUrl()}/api/v1/team/auth/verify?${new URLSearchParams({ token })}`;
    try {
      await mailer.sendSignInLink({ to: email, link, kind: "team" });
    } catch (err) {
      app.log.error({ err }, "team sign-in email failed");
      throw new ApiError(502, "email_failed", "We couldn't send the link. Try again in a moment.");
    }
    return reply.status(202).send({ sent: true });
  });

  app.get("/team/auth/verify", { config: ipLimit }, async (req, reply) => {
    const token = (req.query as { token?: unknown }).token;
    const expired = `${teamUrl()}/login?error=link_expired`;
    if (typeof token !== "string" || token.length < 16) return reply.redirect(expired);

    const link = await store.findLink(sha256(token));
    const t = now();
    if (!link || link.usedAt || link.expiresAt.getTime() <= t.getTime()) return reply.redirect(expired);
    if (!link.email.startsWith(TEAM_LINK_PREFIX)) return reply.redirect(expired);
    const email = link.email.slice(TEAM_LINK_PREFIX.length);
    if (!isMember(email)) return reply.redirect(`${teamUrl()}/login?error=not_allowed`);

    await store.useTeamLink(link.id, link.email, t);
    setTeamSession(reply, email);
    req.log.info({ team: email, action: "signed_in" }, "team sign-in");
    return reply.redirect(`${teamUrl()}/companies`);
  });

  app.post("/team/auth/logout", async (_req, reply) => {
    clearTeamSession(reply);
    return reply.status(204).send();
  });

  app.get("/team/me", async (req) => {
    const member = requireTeam(req, roster(), READ);
    const env = app.deps.deployEnv;
    return {
      account_type: "team",
      email: member.email,
      role: member.role,
      environment: env,
      can_reset_data: member.role === "admin" && canResetData(env),
    };
  });

  /**
   * Staging and local only: wipe every owner account so the onboarding can be tested again from scratch.
   * On production the route answers 404 as if it didn't exist. The body must say {"confirm":"RESET"}.
   */
  app.post("/team/admin/reset-data", async (req) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    if (!canResetData(app.deps.deployEnv)) throw new ApiError(404, "not_found", "Not found.");
    const body = z.object({ confirm: z.literal("RESET") }).safeParse(req.body);
    if (!body.success) throw new ApiError(422, "confirm_required", "Type RESET to confirm.", "confirm");
    const { accounts } = await app.deps.team.resetData();
    req.log.warn({ team: email, action: "data.reset", env: app.deps.deployEnv, accounts }, "team reset all data");
    return { deleted_accounts: accounts };
  });

  app.get("/team/companies", async (req) => {
    const { email } = requireTeam(req, roster(), READ);
    const parsed = CompaniesQuery.safeParse(req.query);
    if (!parsed.success) throw new ApiError(422, "invalid_query", "Check the search and sort.");
    const { q, sort, filter, page } = parsed.data;
    const query = q || null;
    // One more than a page, to know whether there is a next one.
    const [rows, counts] = await Promise.all([
      app.deps.team.listCompanies({ q: query, sort: sort as CompanySort, filter: filter as CompanyFilter, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE + 1 }),
      app.deps.team.countCompanies(query),
    ]);
    req.log.info({ team: email, action: "companies.list", q: query, filter, page }, "team viewed companies");
    return {
      page,
      has_more: rows.length > PAGE_SIZE,
      counts: { all: counts.all, done: counts.done, setup: counts.all - counts.done },
      companies: rows.slice(0, PAGE_SIZE).map(rowJson),
    };
  });

  app.get("/team/companies/:id", async (req) => {
    const { email } = requireTeam(req, roster(), READ);
    const id = (req.params as { id: string }).id;
    const c = typeof id === "string" && id.length <= 64 ? await app.deps.team.getCompany(id) : null;
    if (!c) throw new ApiError(404, "not_found", "We couldn't find that company.");
    req.log.info({ team: email, action: "company.view", userId: id }, "team opened a company");
    return detailJson(c);
  });
};

function rowJson(r: CompanyRow) {
  return {
    user_id: r.userId,
    business_id: r.businessId,
    name: r.name,
    owner_email: r.ownerEmail,
    step: r.step,
    signed_up_at: r.signedUpAt.toISOString(),
    last_login_at: r.lastLoginAt?.toISOString() ?? null,
    facebook: r.pageName || r.adAccountName ? { page: r.pageName, ad_account: r.adAccountName } : null,
    budget: r.weeklyBudgetCents != null ? { weekly_amount_cents: r.weeklyBudgetCents, currency: r.currency ?? "USD" } : null,
    places_kept: r.placesKept,
    last_lookup: r.lastLookupAt ? { at: r.lastLookupAt.toISOString(), status: r.lastLookupStatus } : null,
  };
}

function detailJson(c: CompanyDetail) {
  return {
    ...rowJson(c),
    phone: c.phone,
    presence: c.presence,
    owner_notes: c.userNotes,
    places: c.places,
    runs: c.runs.map((r) => ({
      id: r.id,
      type: "crawl" as const,
      status: r.status,
      attempt: r.attempt,
      query: r.query,
      hint: r.hint,
      created_at: r.createdAt.toISOString(),
      started_at: r.startedAt?.toISOString() ?? null,
      finished_at: r.finishedAt?.toISOString() ?? null,
      cost_usd: r.costMicros != null ? r.costMicros / 1e6 : null,
      pages_read: r.pagesRead,
      searches: r.searches,
      stopped_by: r.stoppedBy,
      error: r.error,
    })),
    // Not stored yet: the plan's fact, asset and past-ad tables come later.
    facts: [],
    assets: [],
    past_ads: [],
  };
}
