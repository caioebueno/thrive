import type { FastifyPluginAsync } from "fastify";
import { ApiError } from "../lib/errors.js";
import { requireUserId } from "../lib/session.js";
import { ActionDecision, JournalQuery } from "../journal/entry.js";
import { actionJson, entryJson } from "../journal/json.js";

// The owner's journal: entries the team has published, newest first, and the For you actions in them.
export const journalRoutes: FastifyPluginAsync = async (app) => {
  const now = () => app.deps.now?.() ?? new Date();

  app.get("/journal", async (req) => {
    const userId = requireUserId(req);
    const q = JournalQuery.parse(req.query);
    const b = await app.deps.business.getBusiness(userId);
    if (!b) return { entries: [], next_before: null };
    const rows = await app.deps.journal.list(b.id, { status: "published", before: q.before, take: q.limit + 1 });
    const page = rows.slice(0, q.limit);
    return { entries: page.map(entryJson), next_before: rows.length > q.limit ? page.at(-1)!.date : null };
  });

  app.post("/journal/actions/:id", { config: { rateLimit: { max: 60, timeWindow: "1 hour" } } }, async (req) => {
    const userId = requireUserId(req);
    const { decision } = ActionDecision.parse(req.body);
    const id = (req.params as { id: string }).id;
    const [b, a] = await Promise.all([
      app.deps.business.getBusiness(userId),
      typeof id === "string" && id.length <= 64 ? app.deps.journal.getAction(id) : null,
    ]);
    if (!b || !a || a.businessId !== b.id || a.entryStatus !== "published") {
      throw new ApiError(404, "not_found", "We couldn’t find that suggestion.");
    }
    if (decision === "skip" && a.skipLabel === null) {
      throw new ApiError(409, "cannot_skip", "This one needs you. It can’t be skipped.");
    }
    const done = await app.deps.journal.decideAction(a.id, decision === "approve" ? "approved" : "skipped", now());
    if (!done) {
      const current = await app.deps.journal.getAction(a.id);
      throw new ApiError(409, "already_decided", "You already answered this one.", undefined, { action: current ? actionJson(current) : null });
    }
    req.log.info({ userId, action: `journal.${decision}`, journalActionId: a.id }, "owner answered a journal action");
    return { action: actionJson(done) };
  });
};
