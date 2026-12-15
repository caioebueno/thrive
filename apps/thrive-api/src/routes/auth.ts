import type { FastifyPluginAsync } from "fastify";

// TODO: POST /auth/magic-link    { email } -> sends sign-in/sign-up email via Resend (rate limited)
// TODO: GET  /auth/verify?token  -> consumes MagicLink, creates User if new, sets session, redirects to WEB_URL
// TODO: POST /auth/logout        -> clears session
export const authRoutes: FastifyPluginAsync = async (_app) => {};
