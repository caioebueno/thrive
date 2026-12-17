import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { randomToken, sha256 } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { STEP_PATH } from "../lib/onboarding.js";
import { clearSession, setSession } from "../lib/session.js";
import { TEAM_LINK_PREFIX } from "../lib/team.js";

const LINK_TTL_MS = 15 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000; // at most 1 link a minute per email
const HOURLY_MAX = 5; // and 5 an hour

const EmailBody = z.object({ email: z.string().trim().toLowerCase().email() });

function parseEmail(body: unknown): string {
  const r = EmailBody.safeParse(body);
  if (!r.success) {
    throw new ApiError(422, "invalid_email", "Check your email address, like name@business.com.", "email");
  }
  return r.data.email;
}

/** Per-IP limit on top of the per-email one. */
const ipLimit = {
  rateLimit: {
    max: 20,
    timeWindow: "1 minute",
    errorResponseBuilder: (_req: FastifyRequest, ctx: { ttl: number }) =>
      new ApiError(429, "rate_limited", "Too many tries. Wait a minute, then try again.", undefined, {
        retry_after: Math.max(1, Math.ceil(ctx.ttl / 1000)),
      }),
  },
};

export const authRoutes: FastifyPluginAsync = async (app) => {
  const { store, webUrl } = app.deps;
  const now = () => app.deps.now?.() ?? new Date();

  async function sendLink(email: string, kind: "signup" | "login", reply: FastifyReply) {
    const t = now();
    const recent = await store.linkTimesSince(email, new Date(t.getTime() - 60 * 60 * 1000));
    const last = recent.at(-1);
    if (last && t.getTime() - last.getTime() < MIN_GAP_MS) {
      const wait = Math.ceil((MIN_GAP_MS - (t.getTime() - last.getTime())) / 1000);
      throw new ApiError(429, "rate_limited", "We just sent a link. Wait a minute before asking for another.", undefined, {
        retry_after: wait,
      });
    }
    if (recent.length >= HOURLY_MAX && recent[0]) {
      const wait = Math.ceil((recent[0].getTime() + 60 * 60 * 1000 - t.getTime()) / 1000);
      throw new ApiError(429, "rate_limited", "That's a lot of links in an hour. Try again later.", undefined, {
        retry_after: wait,
      });
    }

    const mailer = app.deps.mailer;
    if (!mailer) throw new ApiError(503, "not_configured", "Email isn't set up on the server yet.", undefined, { key: "RESEND_API_KEY" });

    const token = randomToken();
    await store.createLink({ email, tokenHash: sha256(token), expiresAt: new Date(t.getTime() + LINK_TTL_MS) });
    const link = `${webUrl}/api/v1/auth/verify?${new URLSearchParams({ token })}`;
    try {
      await mailer.sendSignInLink({ to: email, link, kind });
    } catch (err) {
      app.log.error({ err }, "sign-in email failed");
      throw new ApiError(502, "email_failed", "We couldn't send the link. Try again in a moment.");
    }
    return reply.status(202).send({ sent: true });
  }

  // Sign up and log in both send a link; the account is created when a link is used.
  // An email that already has an account gets a log-in link, and an unknown one gets a sign-up link,
  // so the response never reveals which emails exist.
  async function sendForEmail(req: FastifyRequest, reply: FastifyReply) {
    const email = parseEmail(req.body);
    const kind = (await store.userExists(email)) ? "login" : "signup";
    return sendLink(email, kind, reply);
  }

  app.post("/auth/signup", { config: ipLimit }, sendForEmail);
  app.post("/auth/login", { config: ipLimit }, sendForEmail);
  app.post("/auth/link/resend", { config: ipLimit }, sendForEmail);

  app.get("/auth/verify", { config: ipLimit }, async (req, reply) => {
    const token = (req.query as { token?: unknown }).token;
    const expired = `${webUrl}/login?error=link_expired`;
    if (typeof token !== "string" || token.length < 16) return reply.redirect(expired);

    const link = await store.findLink(sha256(token));
    const t = now();
    if (!link || link.usedAt || link.expiresAt.getTime() <= t.getTime()) return reply.redirect(expired);
    // Team sign-in links share the table; they never open or create an owner account.
    if (link.email.startsWith(TEAM_LINK_PREFIX)) return reply.redirect(expired);

    const user = await store.consumeLink(link.id, link.email, t);
    setSession(reply, user.id);
    return reply.redirect(`${webUrl}${STEP_PATH[user.step]}`);
  });

  app.post("/auth/logout", async (_req, reply) => {
    clearSession(reply);
    return reply.status(204).send();
  });
};
