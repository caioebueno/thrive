import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import { DEFAULT_LABEL, platformFor, siteLabel, type Candidate, socialCandidate } from "../lib/channels.js";
import type { BusinessRecord, IdentifyRecord, IdentityRecord, PlaceRecord } from "../lib/businessStore.js";
import { candidateJson, shortLink } from "../lib/identify.js";
import { ApiError } from "../lib/errors.js";
import { requireStep, type Step } from "../lib/onboarding.js";
import { parsePhone, parseUrl } from "../lib/presence.js";
import { requireUserId } from "../lib/session.js";
import { initialChecks } from "../jobs/lookup.worker.js";
import { normalizePresence } from "../lib/presence.js";
import { AddPlaceBody, BusinessBody, CheckPlacesBody, ConfirmIdentifyBody, HintBody, IdentifyBody, LookupParams, SupportRequestBody } from "../schemas.js";

/** Lookups allowed per business per day. Each one runs paid web searches. */
export const LOOKUPS_PER_DAY = 6;
/** "Find your business" searches allowed per owner per day. */
export const IDENTIFIES_PER_DAY = 6;
/** Searches an owner gets on "Find your business" before only "Get help from Thrive" is left. */
export const IDENTIFY_TRIES = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export const businessRoutes: FastifyPluginAsync = async (app) => {
  const { store, business: biz } = app.deps;
  const now = () => app.deps.now?.() ?? new Date();

  async function stepOf(req: FastifyRequest): Promise<{ userId: string; step: Step }> {
    const userId = requireUserId(req);
    const step = await store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    return { userId, step };
  }

  async function businessOf(userId: string): Promise<BusinessRecord> {
    const b = await biz.getBusiness(userId);
    if (!b) throw new ApiError(409, "no_business", "Tell us your business name first.");
    return b;
  }

  const startLookup = (b: BusinessRecord, hint: string | null) => startBusinessLookup(app, b, hint);

  /** What "Your business" needs to resume: who they are (once confirmed), their latest search and lookup. */
  app.get("/business", async (req) => {
    const userId = requireUserId(req);
    const [b, identity, identify] = await Promise.all([biz.getBusiness(userId), biz.getIdentity(userId), biz.latestIdentify(userId)]);
    const latest = b ? await biz.latestLookup(b.id) : null;
    // A lookup from before the business was (re)confirmed was for another business.
    const current = latest && (!identity?.identifiedAt || latest.createdAt >= identity.identifiedAt) ? latest : null;
    return {
      business: b && identity ? { ...identityJson(identity), presence: b.presence } : null,
      lookup_id: current?.id ?? null,
      identify: identify ? identifySummary(identify) : null,
    };
  });

  app.post("/business/identify", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const body = IdentifyBody.parse(req.body);
    const latest = await biz.latestIdentify(userId);
    if (latest && (latest.status === "queued" || latest.status === "running")) {
      throw new ApiError(409, "identify_running", "We’re still looking. Give it a moment.", undefined, { identify_id: latest.id });
    }
    if ((await biz.identifiesSince(userId, new Date(now().getTime() - DAY_MS))) >= IDENTIFIES_PER_DAY) {
      throw new ApiError(429, "too_many_searches", "That’s a lot of searches for one day. Get help from Thrive, or try again tomorrow.");
    }
    const identity = await biz.getIdentity(userId);
    // Tries count from the last confirmed business; a search that failed on our side doesn't use one.
    const fresh = !latest || (identity?.identifiedAt && latest.createdAt <= identity.identifiedAt);
    const attempt = fresh ? 1 : latest!.status === "failed" ? latest!.attempt : latest!.attempt + 1;
    if (attempt > IDENTIFY_TRIES) {
      throw new ApiError(409, "no_tries_left", "We couldn’t find your business. Someone from Thrive can help you finish.");
    }
    const row = await biz.createIdentify(userId, { name: body.name, description: body.description, city: body.city, foundAt: body.found_at, attempt });
    await app.deps.identifies.enqueue(row.id);
    return reply.status(202).send({ identify_id: row.id });
  });

  async function identifyOf(userId: string, id: string): Promise<IdentifyRecord> {
    const row = await biz.getIdentify(id);
    if (!row || row.userId !== userId) throw new ApiError(404, "not_found", "We couldn’t find that search.");
    return row;
  }

  app.get("/business/identify/:id", async (req) => {
    const userId = requireUserId(req);
    const { id } = LookupParams.parse(req.params);
    const row = await identifyOf(userId, id);
    const running = row.status === "queued" || row.status === "running";
    return {
      ...identifySummary(row),
      name: row.name,
      description: row.description,
      city: row.city,
      found_at: row.foundAt,
      candidates: running ? [] : row.candidates.map(candidateJson),
    };
  });

  app.post("/business/identify/:id/confirm", async (req) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const { id } = LookupParams.parse(req.params);
    const { candidate_id } = ConfirmIdentifyBody.parse(req.body);
    const row = await identifyOf(userId, id);
    const c = row.status === "done" ? row.candidates.find((x) => x.id === candidate_id) : undefined;
    if (!c) throw new ApiError(409, "not_a_match", "That match isn’t available any more. Search again.");
    const b = await biz.saveIdentity(userId, {
      name: c.name,
      description: row.description,
      city: c.city ?? row.city,
      category: c.category,
      website: c.website,
      phone: c.phone,
      logoUrl: c.logo_url,
      socials: { instagram: c.instagram, facebook: c.facebook, maps_url: c.maps_url },
      at: now(),
    });
    await biz.updateIdentify(row.id, { chosenId: c.id });
    if (c.logo_url) {
      // The ad agents use it as the Page image. Never fails the confirm.
      await app.deps.gather
        .addAssets(b.id, "web", {}, [{ kind: "logo", url: c.logo_url, pageUrl: c.website, description: `${c.name} logo` }])
        .catch((err) => req.log.warn({ err }, "identify: logo not saved"));
    }
    const identity = await biz.getIdentity(userId);
    return { business: identityJson(identity!) };
  });

  app.post("/business/identify/:id/reject", async (req) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const { id } = LookupParams.parse(req.params);
    const row = await identifyOf(userId, id);
    if (row.status !== "done") throw new ApiError(409, "not_a_match", "There’s nothing to turn down in this search.");
    if (!row.rejectedAt) await biz.updateIdentify(row.id, { rejectedAt: now() });
    return identifySummary({ ...row, rejectedAt: row.rejectedAt ?? now() });
  });

  app.post("/business", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const body = BusinessBody.parse(req.body);
    const current = await biz.getBusiness(userId);
    const name = body.name ?? current?.name;
    if (!name) throw new ApiError(409, "no_business", "Find your business first.");
    const latest = current ? await biz.latestLookup(current.id) : null;
    if (latest && (latest.status === "queued" || latest.status === "running")) {
      throw new ApiError(409, "lookup_running", "We’re still looking. Give it a moment.", undefined, { lookup_id: latest.id });
    }
    const phone = parsePhone(body.presence);
    const b = await biz.saveBusiness(userId, { name, presence: body.presence, phone: phone?.e164 ?? (await biz.getIdentity(userId))?.phone ?? null });
    const lookupId = await startLookup(b, null);
    return reply.status(202).send({ lookup_id: lookupId });
  });

  app.get("/business/lookups/:id", async (req) => {
    const userId = requireUserId(req);
    const { id } = LookupParams.parse(req.params);
    const lookup = await biz.getLookup(id);
    if (!lookup || lookup.userId !== userId) throw new ApiError(404, "not_found", "We couldn’t find that search.");
    const running = lookup.status === "queued" || lookup.status === "running";
    const places = running ? [] : await biz.listPlaces(lookup.businessId);
    return {
      status: running ? "running" : lookup.status,
      attempt: lookup.attempt,
      checks: lookup.checks,
      places: places.map(placeJson),
    };
  });

  app.post("/business/lookups/:id/hint", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const { id } = LookupParams.parse(req.params);
    const { text } = HintBody.parse(req.body);
    const b = await businessOf(userId);
    const lookup = await biz.getLookup(id);
    if (!lookup || lookup.userId !== userId) throw new ApiError(404, "not_found", "We couldn’t find that search.");
    const lookupId = await startLookup(b, text);
    return reply.status(202).send({ lookup_id: lookupId });
  });

  app.post("/business/places", { config: { rateLimit: { max: 30, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const { value } = AddPlaceBody.parse(req.body);
    const b = await businessOf(userId);
    const candidate = await placeFromInput(value, app.deps.fetchPage);
    if (!candidate) {
      throw new ApiError(422, "not_reachable", "We couldn’t open that. Check the link or number and try again.", "value");
    }
    const existing = await biz.listPlaces(b.id);
    const same = existing.find((p) => (candidate.phone ? p.phone === candidate.phone && !p.url : p.url === candidate.url));
    if (same) {
      await biz.setChecked(b.id, [{ id: same.id, checked: true }]);
      return reply.status(201).send({ place: placeJson({ ...same, checked: true }) });
    }
    const [place] = await biz.addPlaces(b.id, null, [{ ...candidate, checked: true }]);
    return reply.status(201).send({ place: placeJson(place!) });
  });

  app.put("/business/places", async (req) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const { places } = CheckPlacesBody.parse(req.body);
    const b = await businessOf(userId);
    await biz.setChecked(b.id, places);
    const confirmed = await biz.confirmPlaces(b.id);
    if (confirmed === 0) {
      throw new ApiError(422, "none_checked", "Keep at least one place where people can buy from you.");
    }
    // Next is Connect Facebook. Someone who already connected (and picked) earlier keeps their place.
    const c = await store.getConnection(userId);
    const next: Step = c?.adAccountId && c.pageId ? "budget" : c ? "pick_assets" : "connect_facebook";
    await store.setStep(userId, next);
    return { step: next };
  });

  app.post("/support/requests", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    const body = SupportRequestBody.parse(req.body);
    const me = await store.findMe(userId);
    if (!me) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    if (body.reason !== "no_online_presence") {
      // "Let's set this up together": Thrive calls or texts them, so name and phone are required.
      if (!body.name) throw new ApiError(422, "invalid", "Enter your name.", "name");
      const phone = body.phone ? parsePhone(body.phone) : null;
      if (!phone) throw new ApiError(422, "invalid", body.phone ? "Enter a phone number we can call, like (973) 555-0142." : "Enter your phone number.", "phone");
      const { id } = await biz.createSupportRequest({
        userId,
        name: body.name,
        reason: body.reason,
        channel: "phone",
        contact: phone.e164,
        note: body.note,
        step,
      });
      req.log.info({ supportRequestId: id, reason: body.reason }, "support request created");
      return reply.status(201).send({ id, phone: phone.display });
    }
    const { id } = await biz.createSupportRequest({
      userId,
      reason: body.reason,
      channel: "email",
      contact: me.email,
      note: body.note,
      step,
    });
    req.log.info({ supportRequestId: id, reason: body.reason }, "support request created");
    return reply.status(201).send({ id, email: me.email });
  });
};

/** Where a "Find your business" search stands, and whether another search is allowed. */
function identifySummary(r: IdentifyRecord) {
  const running = r.status === "queued" || r.status === "running";
  return {
    id: r.id,
    status: running ? ("running" as const) : r.status,
    attempt: r.attempt,
    rejected: r.rejectedAt !== null,
    /** False after the last try missed: only "Get help from Thrive" is left. */
    can_search_again: r.status === "failed" || r.attempt < IDENTIFY_TRIES,
  };
}

/** The confirmed business as the app shows it: card on "How do people buy from you?" and Settings. */
export function identityJson(i: IdentityRecord) {
  return {
    name: i.name,
    description: i.description,
    city: i.city,
    category: i.category,
    website: i.website,
    logo_url: i.logoUrl,
    link: shortLink(i.website ?? i.socials?.instagram ?? i.socials?.facebook ?? null),
    identified: i.identifiedAt !== null,
  };
}

/** Starts a paid lookup for the business, within the daily limit. Returns its id. */
export async function startBusinessLookup(app: FastifyInstance, b: BusinessRecord, hint: string | null): Promise<string> {
  const biz = app.deps.business;
  const now = app.deps.now?.() ?? new Date();
  if ((await biz.lookupsSince(b.id, new Date(now.getTime() - DAY_MS))) >= LOOKUPS_PER_DAY) {
    throw new ApiError(429, "too_many_lookups", "That’s a lot of searches for one day. Add your places by hand, or try again tomorrow.");
  }
  const latest = await biz.latestLookup(b.id);
  if (latest && (latest.status === "queued" || latest.status === "running")) {
    throw new ApiError(409, "lookup_running", "We’re still looking. Give it a moment.", undefined, { lookup_id: latest.id });
  }
  const presence = normalizePresence(b.presence ?? "");
  const lookup = await biz.createLookup(b.id, {
    query: [b.name, b.presence].filter(Boolean).join(" · "),
    hint,
    // Tries count again from 1 for a newly confirmed business.
    attempt: latest && (!b.identifiedAt || latest.createdAt >= b.identifiedAt) ? latest.attempt + 1 : 1,
    checks: initialChecks(presence.type === "url" || !!b.website),
  });
  await app.deps.lookups.enqueue(lookup.id);
  return lookup.id;
}

export function placeJson(p: PlaceRecord) {
  return {
    id: p.id,
    kind: p.kind,
    name: p.name,
    label: p.label,
    url: p.url,
    phone: p.phone,
    /** Line under the name: the link without https://, or the phone number written out. */
    detail: p.url ? shortUrl(p.url) : p.phone ? (parsePhone(p.phone)?.display ?? p.phone) : "",
    confidence: p.confidence,
    checked: p.checked,
    source: p.source,
  };
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

/** "Add a place": a phone number, or a link that loads. */
export async function placeFromInput(value: string, fetchPage: (url: string) => Promise<{ url: string; status: number; html: string }>): Promise<Candidate | null> {
  // A profile link or @handle the owner typed is theirs. Instagram and the others can't be read, so it isn't fetched.
  const handle = /^@([\w.]{2,30})$/.exec(value.trim());
  const social = socialCandidate(handle ? `https://www.instagram.com/${handle[1]}` : value.trim(), "input", "high");
  if (social) return social;
  const wa = /^(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com)\//i.test(value);
  const url = wa ? null : parseUrl(value);
  if (!url) {
    const digits = wa ? `+${value.replace(/^.*?wa\.me\//i, "").replace(/\D/g, "")}` : value;
    const phone = parsePhone(digits);
    if (!phone) return null;
    return wa
      ? { kind: "whatsapp", name: "WhatsApp", label: DEFAULT_LABEL.whatsapp, phone: phone.e164, confidence: "high", origin: "input" }
      : { kind: "phone", name: "Phone", label: DEFAULT_LABEL.phone, phone: phone.e164, confidence: "high", origin: "input" };
  }
  try {
    const page = await fetchPage(url.url);
    // Delivery apps and marketplaces often turn bots away with 403; the link itself is still fine.
    if (page.status === 404 || page.status === 410 || page.status >= 500) return null;
    const platform = platformFor(page.url);
    if (platform) {
      return { kind: platform.kind, name: platform.name, label: DEFAULT_LABEL[platform.kind], url: page.url, confidence: "high", origin: "input" };
    }
    if (page.status >= 400) return null;
    return { kind: "website", name: url.host, label: siteLabel(page.html), url: page.url, confidence: "high", origin: "input" };
  } catch {
    return null;
  }
}
