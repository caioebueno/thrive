import type { FastifyPluginAsync } from "fastify";
import { ApiError } from "../lib/errors.js";
import { back, canGoBack } from "../lib/onboarding.js";
import { requireUserId } from "../lib/session.js";

// TODO: GET /setup/status -> { step, ready } polled by the setting-up screen until step === "ready"
export const setupRoutes: FastifyPluginAsync = async (app) => {
  /** Back on steps 2 and 3: returns to the step before. */
  app.post("/setup/back", async (req) => {
    const userId = requireUserId(req);
    const step = await app.deps.store.getStep(userId);
    if (!step) throw new ApiError(401, "not_signed_in", "Log in to continue.");
    if (!canGoBack(step)) {
      throw new ApiError(409, "wrong_step", `This action is not available on step "${step}"`, undefined, { step });
    }
    const prev = back(step);
    await app.deps.store.setStep(userId, prev);
    return { step: prev };
  });
};
