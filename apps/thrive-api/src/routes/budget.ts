import type { FastifyPluginAsync } from "fastify";

// TODO: GET  /budget  -> suggested daily budget + current choice
// TODO: POST /budget  { dailyBudgetCents, currency } -> save, advance to setting_up, enqueue setup job
export const budgetRoutes: FastifyPluginAsync = async (_app) => {};
