import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from "fastify";
import { DEFAULT_LABEL, platformFor, siteLabel, type Candidate, socialCandidate } from "../lib/channels.js";
import type { BusinessRecord, PlaceRecord } from "../lib/businessStore.js";
import { ApiError } from "../lib/errors.js";
import { requireStep, type Step } from "../lib/onboarding.js";
import { parsePhone, parseUrl } from "../lib/presence.js";
import { requireUserId } from "../lib/session.js";
import { initialChecks } from "../jobs/lookup.worker.js";
import { normalizePresence } from "../lib/presence.js";
import { AddPlaceBody, BusinessBody, CheckPlacesBody, HintBody, LookupParams, SupportRequestBody } from "../schemas.js";

/** Lookups allowed per business per day. Each one runs paid web searches. */
export const LOOKUPS_PER_DAY = 6;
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

  /** What "Your business" needs to resume: what they typed and the latest lookup. */
  app.get("/business", async (req) => {
    const userId = requireUserId(req);
    const b = await biz.getBusiness(userId);
    const latest = b ? await biz.latestLookup(b.id) : null;
    return { business: b ? { name: b.name, presence: b.presence } : null, lookup_id: latest?.id ?? null };
  });

  app.post("/business", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    requireStep(step, "business");
    const body = BusinessBody.parse(req.body);
    const current = await biz.getBusiness(userId);
    const latest = current ? await biz.latestLookup(current.id) : null;
    if (latest && (latest.status === "queued" || latest.status === "running")) {
      throw new ApiError(409, "lookup_running", "We’re still looking. Give it a moment.", undefined, { lookup_id: latest.id });
    }
    const phone = parsePhone(body.presence);
    const b = await biz.saveBusiness(userId, { name: body.name, presence: body.presence, phone: phone?.e164 ?? null });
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
    await store.setStep(userId, "budget");
    return { step: "budget" as Step };
  });

  app.post("/support/requests", { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } }, async (req, reply) => {
    const { userId, step } = await stepOf(req);
    const body = SupportRequestBody.parse(req.body);
    const me = await store.findMe(userId);
    if (!me) throw new ApiError(401, "not_signed_in", "Log in to continue.");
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
    attempt: (latest?.attempt ?? 0) + 1,
    checks: initialChecks(presence.type === "url"),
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
