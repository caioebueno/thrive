import type { FastifyPluginAsync } from "fastify";
import { ApiError } from "../lib/errors.js";
import { canGoBack } from "../lib/onboarding.js";
import { clearSession, requireUserId } from "../lib/session.js";
import { shownStep } from "../lib/shownStep.js";

export const meRoutes: FastifyPluginAsync = async (app) => {
  // Every screen calls this on load to know who is signed in and which onboarding screen to show.
  app.get("/me", async (req, reply) => {
    const me = await app.deps.store.findMe(requireUserId(req));
    if (!me) {
      clearSession(reply); // the account is gone; drop the stale cookie
      throw new ApiError(401, "not_signed_in", "Log in to continue.");
    }
    const step = await shownStep(app.deps.journal, me.step, me.business?.id ?? null);
    return {
      user: { id: me.id, email: me.email },
      business: me.business,
      onboarding: { step, can_go_back: canGoBack(step) },
    };
  });
};
