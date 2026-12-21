import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { randomToken, sha256 } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { canResetData, findMember, type TeamRole } from "../lib/access.js";
import { buildProfile, ownerFacts, type FactRecord } from "../lib/facts.js";
import type { AssetRecord, MetaReadRecord, PastAdRow, SocialAccountRow, SocialReadRecord } from "../lib/gather.js";
import { startMetaRead } from "../jobs/metaRead.worker.js";
import { startSocialRead } from "../jobs/socialRead.worker.js";
import { startPlanRun } from "../agents/planRun.js";
import type { PlanMessageRecord, PlanRunRecord } from "../agents/planStore.js";
import { startBusinessLookup } from "./business.js";
import { EntryInput } from "../journal/entry.js";
import { openFirstDay } from "../jobs/setup.worker.js";
import { teamEntryJson } from "../journal/json.js";
import type { JournalEntryRecord } from "../journal/store.js";
import { clearTeamSession, requireTeam, setTeamSession, TEAM_LINK_PREFIX, type CompanyDetail, type CompanyFilter, type CompanyRow, type CompanySort, type HelpRequestRow } from "../lib/team.js";

const LINK_TTL_MS = 15 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000;
const HOURLY_MAX = 5;
const PAGE_SIZE = 50;

const EmailBody = z.object({ email: z.string().trim().toLowerCase().email() });
const ReviewQuery = z.object({ status: z.enum(["draft", "held"]).default("draft") });
const HoldBody = z.object({ note: z.string().trim().max(500).optional() });
const CompaniesQuery = z.object({
  q: z.string().trim().max(120).optional(),
  sort: z.enum(["attention", "newest", "name", "active"]).default("attention"),
  filter: z.enum(["all", "done", "setup", "help"]).default("all"),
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
      counts: { all: counts.all, done: counts.done, setup: counts.all - counts.done, help: counts.help },
      companies: rows.slice(0, PAGE_SIZE).map(rowJson),
    };
  });

  const company = async (req: FastifyRequest) => {
    const id = (req.params as { id: string }).id;
    const c = typeof id === "string" && id.length <= 64 ? await app.deps.team.getCompany(id) : null;
    if (!c) throw new ApiError(404, "not_found", "We couldn't find that company.");
    return c;
  };

  app.get("/team/companies/:id", async (req) => {
    const { email } = requireTeam(req, roster(), READ);
    const c = await company(req);
    req.log.info({ team: email, action: "company.view", userId: c.userId }, "team opened a company");
    const g = app.deps.gather;
    const [facts, assets, pastAds, reads, socialReads, socialAccounts] = c.businessId
      ? await Promise.all([
          g.listFacts(c.businessId),
          g.listAssets(c.businessId),
          g.listPastAds(c.businessId),
          g.listMetaReads(c.businessId, 50),
          g.listSocialReads(c.businessId, 50),
          g.listSocialAccounts(c.businessId),
        ])
      : [[], [], [], [], [], []];
    return detailJson(c, { facts, assets, pastAds, reads, socialReads, socialAccounts });
  });

  /** Marks a help request handled, once someone on the team has talked to the owner. Admin only. */
  app.post("/team/companies/:id/help/:requestId/handled", async (req) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const c = await company(req);
    const requestId = (req.params as { requestId: string }).requestId;
    const r = typeof requestId === "string" && requestId.length <= 64 ? await app.deps.team.markHelpHandled(c.userId, requestId, email, now()) : null;
    if (!r) throw new ApiError(404, "not_found", "We couldn't find that help request.");
    req.log.info({ team: email, action: "help.handled", userId: c.userId, supportRequestId: r.id }, "team marked help handled");
    return { help: helpJson(r) };
  });

  /** Crawl again: a new lookup of the business, with the owner's daily limit. Admin only. */
  app.post("/team/companies/:id/crawl", async (req, reply) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const c = await company(req);
    const b = await app.deps.business.getBusiness(c.userId);
    if (!b) throw new ApiError(409, "no_business", "This owner hasn’t told us about a business yet.");
    const lookupId = await startBusinessLookup(app, b, null);
    req.log.info({ team: email, action: "company.crawl", userId: c.userId, lookupId }, "team started a crawl");
    return reply.status(202).send({ lookup_id: lookupId });
  });

  /** Read Meta again: every ad account's history and the pixels, read only. Admin only. */
  app.post("/team/companies/:id/read-meta", async (req, reply) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const c = await company(req);
    if (!c.businessId) throw new ApiError(409, "no_business", "This owner hasn’t told us about a business yet.");
    if (!(await app.deps.store.getConnection(c.userId))) throw new ApiError(409, "not_connected", "This owner hasn’t connected Facebook.");
    const id = await startMetaRead(app.deps.gather, app.deps.metaReads, c.businessId, "team");
    req.log.info({ team: email, action: "company.read_meta", userId: c.userId, metaReadId: id }, "team started a Meta read");
    return reply.status(202).send({ meta_read_id: id });
  });

  /** Read social again: every public social account found, in depth. Spends scraping credits. Admin only. */
  app.post("/team/companies/:id/read-social", async (req, reply) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const c = await company(req);
    if (!c.businessId) throw new ApiError(409, "no_business", "This owner hasn’t told us about a business yet.");
    const id = await startSocialRead(app.deps.gather, app.deps.socialReads, c.businessId, "team");
    req.log.info({ team: email, action: "company.read_social", userId: c.userId, socialReadId: id }, "team started a social read");
    return reply.status(202).send({ social_read_id: id });
  });

  /** Run the ad-plan agents for this company. Writes plans only; never touches ads. Spends AI credits. Admin only. */
  app.post("/team/companies/:id/plan-runs", async (req, reply) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const c = await company(req);
    if (!c.businessId) throw new ApiError(409, "no_business", "This owner hasn’t told us about a business yet.");
    const id = await startPlanRun(app.deps.planRuns, app.deps.planRunQueue, c.businessId, "team");
    req.log.info({ team: email, action: "company.plan_run", userId: c.userId, planRunId: id }, "team started a plan run");
    return reply.status(202).send({ plan_run_id: id });
  });

  app.get("/team/companies/:id/plan-runs", async (req) => {
    requireTeam(req, roster(), READ);
    const c = await company(req);
    const runs = c.businessId ? await app.deps.planRuns.listRuns(c.businessId, 50) : [];
    return { plan_runs: runs.map((r) => ({ ...planRunJson(r), messages: r.messageCount })) };
  });

  // The company's journal, drafts included, so the team can read an entry before the owner does.
  app.get("/team/companies/:id/journal", async (req) => {
    requireTeam(req, roster(), READ);
    const c = await company(req);
    const entries = c.businessId ? await app.deps.journal.list(c.businessId, { take: 60 }) : [];
    return { entries: entries.map(teamEntryJson) };
  });

  // Saves a draft entry: the agents' writer will call the store directly; this lets the team add one by hand.
  app.post("/team/companies/:id/journal", async (req, reply) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const c = await company(req);
    if (!c.businessId) throw new ApiError(409, "no_business", "This owner hasn’t told us about a business yet.");
    const input = EntryInput.parse(req.body);
    const saved = await app.deps.journal.saveDraft(c.businessId, input);
    if ("conflict" in saved) throw new ApiError(409, "entry_published", "The owner already has a published entry for that day.");
    req.log.info({ team: email, action: "journal.draft", userId: c.userId, journalEntryId: saved.entry.id }, "team saved a journal draft");
    return reply.status(201).send({ entry: teamEntryJson(saved.entry) });
  });

  /** The company an entry is for, and whether its owner is still waiting on Setting up for it. */
  const entryCompany = async (e: JournalEntryRecord, cache = new Map<string, { user_id: string; name: string; step: string | null }>()) => {
    let c = cache.get(e.businessId);
    if (!c) {
      const biz = await app.deps.business.getBusinessById(e.businessId);
      c = { user_id: biz?.userId ?? "", name: biz?.name ?? "Unknown business", step: biz ? await app.deps.store.getStep(biz.userId) : null };
      cache.set(e.businessId, c);
    }
    return {
      ...teamEntryJson(e),
      company: { user_id: c.user_id, name: c.name },
      owner_waiting: e.kind === "first_plan" && e.status !== "published" && c.step === "setting_up",
    };
  };

  // Journal to review: every company's entries waiting for a yes (or held), first plans whose owner waits first.
  app.get("/team/journal", async (req) => {
    requireTeam(req, roster(), READ);
    const { status } = ReviewQuery.parse(req.query);
    const cache = new Map();
    const entries = await Promise.all((await app.deps.journal.listByStatus(status, 200)).map((e) => entryCompany(e, cache)));
    entries.sort((a, b) => Number(b.owner_waiting) - Number(a.owner_waiting));
    return { entries };
  });

  app.get("/team/journal/:id", async (req) => {
    requireTeam(req, roster(), READ);
    const id = (req.params as { id: string }).id;
    const e = typeof id === "string" && id.length <= 64 ? await app.deps.journal.getEntry(id) : null;
    if (!e) throw new ApiError(404, "not_found", "We couldn't find that entry.");
    return { entry: await entryCompany(e) };
  });

  // The team's yes or no. Every entry needs a yes before the owner sees it. Hold takes a note for the rewrite.
  for (const [path, status] of [["publish", "published"], ["hold", "held"]] as const) {
    app.post(`/team/journal/:id/${path}`, async (req) => {
      const { email } = requireTeam(req, roster(), ADMIN);
      const id = (req.params as { id: string }).id;
      const note = status === "held" ? (HoldBody.parse(req.body ?? {}).note || null) : null;
      const e = typeof id === "string" && id.length <= 64 ? await app.deps.journal.review(id, status, email, now(), note) : null;
      if (!e) throw new ApiError(404, "not_found", "We couldn't find that entry.");
      req.log.info({ team: email, action: `journal.${path}`, journalEntryId: e.id }, "team reviewed a journal entry");
      // The first plan is what the owner waits for on "Setting up": publishing it opens the app for them.
      if (e.status === "published" && e.kind === "first_plan") {
        const biz = await app.deps.business.getBusinessById(e.businessId);
        if (biz) {
          const d = app.deps;
          const opened = await openFirstDay({ setup: d.setup, auth: d.store, mailer: d.mailer, webUrl: d.webUrl, now, log: req.log }, biz.userId);
          if (opened) req.log.info({ team: email, action: "journal.first_day", userId: biz.userId }, "owner's first day opened");
        }
      }
      return { entry: await entryCompany(e) };
    });
  }

  // The run screen polls this while the run is live.
  app.get("/team/plan-runs/:id", async (req) => {
    const { email } = requireTeam(req, roster(), READ);
    const id = (req.params as { id: string }).id;
    const r = typeof id === "string" && id.length <= 64 ? await app.deps.planRuns.getRun(id) : null;
    if (!r) throw new ApiError(404, "not_found", "We couldn't find that run.");
    const [messages, business] = await Promise.all([app.deps.planRuns.listMessages(r.id), app.deps.business.getBusiness(r.userId)]);
    req.log.info({ team: email, action: "plan_run.view", planRunId: r.id }, "team opened a plan run");
    return {
      ...planRunJson(r),
      company: { user_id: r.userId, name: business?.name ?? null },
      stopped_agents: r.stoppedAgents,
      result: r.result ?? null,
      messages: messages.map(messageJson),
    };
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
    last_active_at: r.lastActiveAt.toISOString(),
    help: r.help ? helpJson(r.help) : null,
    open_help: r.openHelp,
    fact_counts: r.facts,
  };
}

function helpJson(h: HelpRequestRow) {
  return {
    id: h.id,
    reason: h.reason,
    name: h.name,
    channel: h.channel,
    contact: h.contact,
    note: h.note,
    step: h.step,
    created_at: h.createdAt.toISOString(),
    handled_at: iso(h.handledAt),
    handled_by: h.handledBy,
  };
}

interface Gathered {
  facts: FactRecord[];
  assets: AssetRecord[];
  pastAds: PastAdRow[];
  reads: MetaReadRecord[];
  socialReads: SocialReadRecord[];
  socialAccounts: SocialAccountRow[];
}

/** What a ScrapeCreators credit costs, roughly, for the runs table. */
const USD_PER_CREDIT = 0.0015;

const iso = (d: Date | null) => d?.toISOString() ?? null;
const month = (d: Date) => d.toISOString().slice(0, 7);

/** Past-ad month rows added up per ad: what it showed, when it ran and what it got. Newest first. */
export function pastAdsJson(rows: PastAdRow[]) {
  const byAd = new Map<string, PastAdRow[]>();
  for (const r of rows) (byAd.get(r.adId) ?? byAd.set(r.adId, []).get(r.adId)!).push(r);
  const ads = [...byAd.values()].map((months) => {
    const first = months[0]!;
    const sorted = months.map((m) => m.month).sort((a, b) => a.getTime() - b.getTime());
    const total = (k: "spendCents" | "impressions" | "clicks" | "sales" | "signUps" | "calls" | "messages") => months.reduce((t, m) => t + m[k], 0);
    return {
      ad_id: first.adId,
      ad_name: first.adName,
      ad_account_id: first.adAccountId,
      ad_account_name: first.adAccountName,
      campaign_name: first.campaignName,
      adset_name: first.adsetName,
      objective: first.objective,
      status: first.status,
      title: first.creativeTitle,
      body: first.creativeBody,
      link_url: first.creativeLinkUrl,
      thumbnail_url: first.thumbnailUrl,
      first_month: month(sorted[0]!),
      last_month: month(sorted.at(-1)!),
      months: months.length,
      currency: first.currency,
      spend_cents: total("spendCents"),
      impressions: total("impressions"),
      clicks: total("clicks"),
      results: { sales: total("sales"), sign_ups: total("signUps"), calls: total("calls"), messages: total("messages") },
    };
  });
  return ads.sort((a, b) => b.last_month.localeCompare(a.last_month) || b.spend_cents - a.spend_cents);
}

function detailJson(c: CompanyDetail, g: Gathered) {
  const owner = c.businessId
    ? ownerFacts({
        name: c.name ?? "",
        presence: c.presence,
        phone: c.phone,
        userNotes: c.userNotes,
        description: c.description,
        city: c.city,
        weeklyBudget:
          c.weeklyBudgetCents != null
            ? `${new Intl.NumberFormat("en-US", { style: "currency", currency: c.currency ?? "USD" }).format(c.weeklyBudgetCents / 100)} a week`
            : null,
        updatedAt: c.businessUpdatedAt ?? c.signedUpAt,
      })
    : [];
  const facts = [...owner, ...g.facts];
  const crawlRuns = c.runs.map((r) => ({
    id: r.id,
    type: "crawl" as const,
    status: r.status,
    attempt: r.attempt,
    query: r.query,
    hint: r.hint,
    created_at: r.createdAt.toISOString(),
    started_at: iso(r.startedAt),
    finished_at: iso(r.finishedAt),
    cost_usd: r.costMicros != null ? r.costMicros / 1e6 : null,
    pages_read: r.pagesRead,
    searches: r.searches,
    facts_found: r.factsFound,
    assets_found: r.assetsFound,
    stopped_by: r.stoppedBy,
    error: r.error,
  }));
  const metaRuns = g.reads.map((r) => ({
    id: r.id,
    type: "meta" as const,
    status: r.status,
    trigger: r.trigger,
    created_at: r.createdAt.toISOString(),
    started_at: iso(r.startedAt),
    finished_at: iso(r.finishedAt),
    // Graph reads cost nothing.
    cost_usd: 0,
    ad_accounts: r.adAccounts,
    ads: r.ads,
    month_rows: r.monthRows,
    stopped_by: r.stoppedBy,
    error: r.error,
  }));
  const socialRuns = g.socialReads.map((r) => ({
    id: r.id,
    type: "social" as const,
    status: r.status,
    trigger: r.trigger,
    created_at: r.createdAt.toISOString(),
    started_at: iso(r.startedAt),
    finished_at: iso(r.finishedAt),
    cost_usd: r.credits != null ? Math.round(r.credits * USD_PER_CREDIT * 100) / 100 : null,
    credits: r.credits,
    accounts: r.accounts,
    posts: r.posts,
    stopped_by: r.stoppedBy,
    error: r.error,
  }));
  const spend = new Map<string, number>();
  for (const r of g.pastAds) spend.set(r.currency, (spend.get(r.currency) ?? 0) + r.spendCents);
  return {
    ...rowJson(c),
    phone: c.phone,
    presence: c.presence,
    owner_notes: c.userNotes,
    description: c.description,
    city: c.city,
    help_requests: c.helpRequests.map(helpJson),
    places: c.places,
    profile: buildProfile(facts).map((p) => ({
      key: p.key,
      value: p.value,
      confidence: p.confidence,
      source: p.source,
      source_url: p.sourceUrl,
      observed_at: p.observedAt.toISOString(),
    })),
    facts: facts
      .sort((a, b) => a.key.localeCompare(b.key) || Number(Boolean(a.replacedAt)) - Number(Boolean(b.replacedAt)) || b.observedAt.getTime() - a.observedAt.getTime())
      .map((f) => ({
        id: f.id,
        key: f.key,
        value: f.value,
        confidence: f.confidence,
        source: f.source,
        source_url: f.sourceUrl,
        evidence: f.evidence,
        observed_at: f.observedAt.toISOString(),
        replaced: f.replacedAt !== null,
      })),
    assets: g.assets.map((a) => ({ id: a.id, kind: a.kind, url: a.url, page_url: a.pageUrl, description: a.description, source: a.source })),
    past_ads: pastAdsJson(g.pastAds),
    past_ads_summary: {
      ad_accounts: new Set(g.pastAds.map((r) => r.adAccountId)).size,
      ads: new Set(g.pastAds.map((r) => r.adId)).size,
      spend: [...spend.entries()].map(([currency, cents]) => ({ currency, cents })),
      last_read_at: iso(g.reads.find((r) => r.status === "done")?.finishedAt ?? null),
    },
    social_accounts: g.socialAccounts.map((a) => ({
      network: a.network,
      handle: a.handle,
      url: a.url,
      name: a.name,
      bio: a.bio,
      followers: a.followers,
      posts_count: a.postsCount,
      posts_read: a.postsRead,
      found_from: a.foundFrom,
      status: a.status,
    })),
    runs: [...crawlRuns, ...metaRuns, ...socialRuns].sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

function planRunJson(r: PlanRunRecord) {
  return {
    id: r.id,
    status: r.status,
    step: r.step,
    trigger: r.trigger,
    error: r.error,
    created_at: r.createdAt.toISOString(),
    started_at: r.startedAt?.toISOString() ?? null,
    finished_at: r.finishedAt?.toISOString() ?? null,
    cost_usd: r.costMicros != null ? r.costMicros / 1e6 : null,
  };
}

function messageJson(m: PlanMessageRecord) {
  return { id: m.id, step: m.step, from: m.from, to: m.to, text: m.text, attachment: m.attachment, data: m.data ?? null, at: m.at.toISOString() };
}
