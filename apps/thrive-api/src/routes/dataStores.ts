import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { ApiError } from "../lib/errors.js";
import type { TeamRole } from "../lib/access.js";
import { requireTeam } from "../lib/team.js";
import { newStoreKey, normalizeDomain } from "../lib/sites.js";
import type { DataStoreRecord, DataStoreRow, SiteEventRecord, SiteSessionRecord } from "../lib/siteStore.js";

const SESSIONS_PAGE = 50;

const Domains = z
  .array(z.string().max(300))
  .max(20)
  .transform((list, ctx) => {
    const out: string[] = [];
    for (const d of list) {
      if (!d.trim()) continue;
      const n = normalizeDomain(d);
      if (!n) {
        ctx.addIssue({ code: "custom", message: `“${d.trim()}” isn’t a domain. Use one like tacoloco.com.` });
        return z.NEVER;
      }
      if (!out.includes(n)) out.push(n);
    }
    return out;
  });

const CreateBody = z.object({
  name: z.string().trim().min(1, "Give the data store a name.").max(80, "Keep the name under 80 characters."),
  business_id: z.string().min(1).max(64).nullable().default(null),
  allowed_domains: Domains.default([]),
  sample_rate: z.number().int().min(0).max(100).default(100),
});

const PatchBody = z
  .object({
    name: z.string().trim().min(1, "Give the data store a name.").max(80, "Keep the name under 80 characters."),
    business_id: z.string().min(1).max(64).nullable(),
    allowed_domains: Domains,
    sample_rate: z.number().int().min(0).max(100),
    status: z.enum(["active", "paused"]),
  })
  .partial();

const PageQuery = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });

function bodyError(err: z.ZodError): ApiError {
  const issue = err.issues[0];
  const field = issue?.path[0] ? String(issue.path[0]) : undefined;
  const message = issue?.code === "custom" || issue?.message?.match(/^[A-Z“]/) ? issue.message : "Check the data store’s details.";
  return new ApiError(422, "invalid_data_store", message, field);
}

export function storeJson(s: DataStoreRecord | DataStoreRow) {
  return {
    id: s.id,
    key: s.key,
    name: s.name,
    business: s.businessId ? { id: s.businessId, name: s.businessName } : null,
    allowed_domains: s.allowedDomains,
    status: s.status,
    sample_rate: s.sampleRate,
    created_by: s.createdBy,
    created_at: s.createdAt.toISOString(),
    ...("sessions7d" in s ? { sessions_7d: s.sessions7d, last_seen_at: s.lastSeenAt?.toISOString() ?? null } : {}),
  };
}

export function sessionJson(s: SiteSessionRecord) {
  const a = s.attribution;
  return {
    id: s.id,
    visitor_id: s.visitorId,
    started_at: s.startedAt.toISOString(),
    last_seen_at: s.lastSeenAt.toISOString(),
    duration_s: Math.max(0, Math.round((s.lastSeenAt.getTime() - s.startedAt.getTime()) / 1000)),
    entry_url: s.entryUrl,
    referrer: s.referrer,
    utm: { source: a.utmSource, medium: a.utmMedium, campaign: a.utmCampaign, content: a.utmContent, term: a.utmTerm },
    ad_click: a.adClickSource ? { source: a.adClickSource, id: a.adClickId } : null,
    device: s.device,
    browser: s.browser,
    os: s.os,
    viewport: s.viewportWidth && s.viewportHeight ? [s.viewportWidth, s.viewportHeight] : null,
    language: s.language,
    timezone: s.timezone,
    country: s.country,
    page_views: s.pageViews,
    clicks: s.clicks,
    rage_clicks: s.rageClicks,
    errors: s.errors,
    max_scroll_pct: s.maxScrollPct,
    conversions: s.conversions,
    recorded: s.recorded,
    recording_bytes: s.recordingBytes,
  };
}

function eventJson(e: SiteEventRecord) {
  return {
    type: e.type, at: e.at.toISOString(), path: e.path, name: e.name, target: e.target, text: e.text, x: e.x, y: e.y,
    value: e.value, conversion: e.conversion, props: e.props ?? null,
  };
}

/**
 * Data stores, in the team area: one per customer site. Creating one gives the public key the site's
 * @thriveowners/recorder sends with. Reads are for any team member; creating and changing are admin only.
 */
export const dataStoreRoutes: FastifyPluginAsync = async (app) => {
  const roster = () => app.deps.teamMembers;
  const now = () => app.deps.now?.() ?? new Date();
  const READ: readonly TeamRole[] = ["admin"];
  const ADMIN: readonly TeamRole[] = ["admin"];
  const sites = () => app.deps.sites;

  const findStore = async (req: FastifyRequest) => {
    const id = (req.params as { id: string }).id;
    const s = typeof id === "string" && id.length <= 64 ? await sites().getStore(id) : null;
    if (!s) throw new ApiError(404, "not_found", "We couldn't find that data store.");
    return s;
  };

  const checkBusiness = async (businessId: string | null) => {
    if (businessId && !(await sites().businessExists(businessId))) {
      throw new ApiError(422, "unknown_business", "That company isn't on Thrive anymore. Pick another.", "business_id");
    }
  };

  app.get("/team/data-stores", async (req) => {
    requireTeam(req, roster(), READ);
    const rows = await sites().listStores(now());
    return { data_stores: rows.map(storeJson) };
  });

  app.post("/team/data-stores", async (req, reply) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const parsed = CreateBody.safeParse(req.body);
    if (!parsed.success) throw bodyError(parsed.error);
    const b = parsed.data;
    await checkBusiness(b.business_id);
    const store = await sites().createStore({
      key: newStoreKey(),
      name: b.name,
      businessId: b.business_id,
      allowedDomains: b.allowed_domains,
      sampleRate: b.sample_rate,
      createdBy: email,
    });
    req.log.info({ team: email, action: "data_store.create", dataStoreId: store.id }, "team made a data store");
    return reply.status(201).send({ data_store: storeJson(store) });
  });

  app.get("/team/data-stores/:id", async (req) => {
    requireTeam(req, roster(), READ);
    const store = await findStore(req);
    const { page } = PageQuery.parse(req.query);
    const rows = await sites().listSessions(store.id, { skip: (page - 1) * SESSIONS_PAGE, take: SESSIONS_PAGE + 1 });
    return {
      data_store: storeJson(store),
      page,
      has_more: rows.length > SESSIONS_PAGE,
      sessions: rows.slice(0, SESSIONS_PAGE).map(sessionJson),
    };
  });

  app.patch("/team/data-stores/:id", async (req) => {
    const { email } = requireTeam(req, roster(), ADMIN);
    const store = await findStore(req);
    const parsed = PatchBody.safeParse(req.body);
    if (!parsed.success) throw bodyError(parsed.error);
    const p = parsed.data;
    if (p.business_id !== undefined) await checkBusiness(p.business_id);
    const saved = await sites().updateStore(store.id, {
      ...(p.name !== undefined && { name: p.name }),
      ...(p.business_id !== undefined && { businessId: p.business_id }),
      ...(p.allowed_domains !== undefined && { allowedDomains: p.allowed_domains }),
      ...(p.sample_rate !== undefined && { sampleRate: p.sample_rate }),
      ...(p.status !== undefined && { status: p.status }),
    });
    if (!saved) throw new ApiError(404, "not_found", "We couldn't find that data store.");
    req.log.info({ team: email, action: "data_store.update", dataStoreId: store.id, fields: Object.keys(p) }, "team changed a data store");
    return { data_store: storeJson(saved) };
  });

  app.get("/team/data-stores/:id/sessions/:sessionId", async (req) => {
    const { email } = requireTeam(req, roster(), READ);
    const store = await findStore(req);
    const found = await sites().getSession(store.id, (req.params as { sessionId: string }).sessionId);
    if (!found) throw new ApiError(404, "not_found", "We couldn't find that visit.");
    req.log.info({ team: email, action: "site_session.view", dataStoreId: store.id, sessionId: found.session.id }, "team opened a visit");
    return { session: sessionJson(found.session), events: found.events.map(eventJson) };
  });

  /** The visit's rrweb events in order, for the replay player. */
  app.get("/team/data-stores/:id/sessions/:sessionId/recording", async (req) => {
    requireTeam(req, roster(), READ);
    const store = await findStore(req);
    const found = await sites().getSession(store.id, (req.params as { sessionId: string }).sessionId);
    if (!found) throw new ApiError(404, "not_found", "We couldn't find that visit.");
    const chunks = await sites().recordingChunks(found.session.id);
    const events: unknown[] = [];
    for (const c of chunks) events.push(...(JSON.parse(gunzipSync(c).toString("utf8")) as unknown[]));
    return { events };
  });
};
