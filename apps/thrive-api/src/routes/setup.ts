import type { FastifyPluginAsync } from "fastify";

// TODO: GET /setup/status -> { step, ready } polled by the setting-up screen until step === "ready"
export const setupRoutes: FastifyPluginAsync = async (_app) => {};
