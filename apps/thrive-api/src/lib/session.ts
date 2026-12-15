import type { FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "./errors.js";

export const SESSION_COOKIE = "thrive_session";
const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30;

// TODO: back sessions with a signed cookie holding the user id (and a session version for logout-everywhere).

export function setSession(reply: FastifyReply, userId: string): void {
  reply.setCookie(SESSION_COOKIE, userId, {
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    signed: true,
    maxAge: SESSION_MAX_AGE_S,
  });
}

export function clearSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

export function sessionUserId(req: FastifyRequest): string | null {
  const raw = req.cookies[SESSION_COOKIE];
  if (!raw) return null;
  const result = req.unsignCookie(raw);
  return result.valid ? result.value : null;
}

export function requireUserId(req: FastifyRequest): string {
  const id = sessionUserId(req);
  if (!id) throw new ApiError(401, "unauthenticated", "Please log in again");
  return id;
}
