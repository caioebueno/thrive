import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "../lib/errors.js";
import {
  attribution,
  batchCounts,
  COLLECT_BODY_LIMIT,
  CollectBody,
  countryFrom,
  originAllowed,
  parseUserAgent,
  STORE_KEY_RE,
} from "../lib/sites.js";

const collectLimit = {
  rateLimit: {
    // One visitor sends a batch every few seconds; this leaves room for many visitors behind one IP.
    max: 240,
    timeWindow: "1 minute",
    errorResponseBuilder: (_req: FastifyRequest, ctx: { ttl: number }) =>
      new ApiError(429, "rate_limited", "Too many batches. Wait a minute.", undefined, { retry_after: Math.max(1, Math.ceil(ctx.ttl / 1000)) }),
  },
};

/** Customer sites post from their own origin, so these routes answer CORS for any origin. No cookies are read. */
function cors(req: FastifyRequest, reply: FastifyReply): void {
  const origin = req.headers.origin;
  reply.header("access-control-allow-origin", origin ?? "*");
  reply.header("vary", "origin");
}

/**
 * Public routes @thriveowners/recorder posts to. The body is JSON sent as text/plain (so browsers skip the preflight and
 * navigator.sendBeacon works on page hide). Answers { record } so the recorder knows whether to keep recording.
 */
export const collectRoutes: FastifyPluginAsync = async (app) => {
  const now = () => app.deps.now?.() ?? new Date();
  const random = () => app.deps.random?.() ?? Math.random();

  app.options("/collect/:key", async (req, reply) => {
    cors(req, reply);
    reply.header("access-control-allow-methods", "POST, OPTIONS");
    reply.header("access-control-allow-headers", "content-type");
    reply.header("access-control-max-age", "86400");
    return reply.status(204).send();
  });

  app.post("/collect/:key", { config: collectLimit, bodyLimit: COLLECT_BODY_LIMIT }, async (req, reply) => {
    cors(req, reply);
    const key = (req.params as { key: string }).key;
    if (!STORE_KEY_RE.test(key)) throw new ApiError(404, "unknown_store", "No data store has that key.");
    const store = await app.deps.sites.findByKey(key);
    if (!store) throw new ApiError(404, "unknown_store", "No data store has that key.");
    if (!originAllowed(req.headers.origin, store.allowedDomains)) {
      throw new ApiError(403, "origin_not_allowed", "This site isn't on the data store's list of domains.");
    }
    if (store.status !== "active") throw new ApiError(403, "store_paused", "This data store is paused.");

    let raw: unknown = req.body;
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch {
        throw new ApiError(400, "invalid_json", "The batch isn't valid JSON.");
      }
    }
    const parsed = CollectBody.safeParse(raw);
    if (!parsed.success) throw new ApiError(422, "invalid_batch", "The batch doesn't match the recorder's format.");
    const { session, events, recording } = parsed.data;

    const t = now();
    const ua = req.headers["user-agent"];
    const result = await app.deps.sites.recordBatch({
      storeId: store.id,
      session: {
        clientId: session.id,
        visitorId: session.visitor_id,
        // A wrong clock in the browser shouldn't put a visit in the future.
        startedAt: new Date(Math.min(session.started_at, t.getTime())),
        entryUrl: session.entry_url.split("#")[0]!,
        referrer: session.referrer || null,
        attribution: attribution(session.entry_url),
        device: parseUserAgent(typeof ua === "string" ? ua : undefined),
        viewportWidth: session.viewport?.[0] ?? null,
        viewportHeight: session.viewport?.[1] ?? null,
        language: session.language ?? null,
        timezone: session.timezone ?? null,
        country: countryFrom(req.headers),
      },
      sampleRate: store.sampleRate,
      events,
      counts: batchCounts(events),
      recording: recording ?? null,
      now: t,
      random,
    });
    return reply.status(200).send({ record: result.record });
  });
};
