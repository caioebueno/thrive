import type { FastifyPluginAsync } from "fastify";

// TODO: GET  /facebook/connect        -> redirect to Facebook Login for Business (state in signed cookie)
// TODO: GET  /facebook/callback       -> exchange code, store encrypted token, advance to pick_assets
// TODO: GET  /facebook/assets         -> list ad accounts and pages
// TODO: POST /facebook/assets         { adAccountId, pageId } -> save choice, advance to business
// TODO: POST /onboarding/back         -> Back on steps 2 and 3
export const facebookRoutes: FastifyPluginAsync = async (_app) => {};
