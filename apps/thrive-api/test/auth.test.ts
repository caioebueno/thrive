import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cookieFrom, testApp, tokenFrom, WEB } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
beforeEach(async () => {
  t = await testApp();
});
afterEach(async () => {
  await t.app.close();
});

const post = (url: string, payload?: unknown, cookie?: string) =>
  t.app.inject({ method: "POST", url, payload: payload as object, headers: cookie ? { cookie } : {} });

async function signIn(email = "owner@business.com") {
  await post("/v1/auth/signup", { email });
  const link = t.sent.at(-1)!.link;
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(link)}` });
  return { res, cookie: cookieFrom(res.headers["set-cookie"]) };
}

describe("POST /v1/auth/signup", () => {
  it("sends a sign-up link to a new email and returns 202", async () => {
    const res = await post("/v1/auth/signup", { email: "  Owner@Business.com " });
    expect(res.statusCode).toBe(202);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ to: "owner@business.com", kind: "signup" });
    expect(t.sent[0]!.link.startsWith(`${WEB}/api/v1/auth/verify?token=`)).toBe(true);
  });

  it("sends a log-in link instead when the account exists", async () => {
    await signIn();
    t.advance(2 * 60_000);
    const res = await post("/v1/auth/signup", { email: "owner@business.com" });
    expect(res.statusCode).toBe(202);
    expect(t.sent.at(-1)!.kind).toBe("login");
  });

  it("rejects a bad email with 422 invalid_email on the email field", async () => {
    const res = await post("/v1/auth/signup", { email: "owner@thrive" });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { code: "invalid_email", field: "email" } });
    expect(t.sent).toHaveLength(0);
  });

  it("returns 503 not_configured when email isn't set up", async () => {
    await t.app.close();
    t = await testApp({ mailer: null });
    const res = await post("/v1/auth/signup", { email: "owner@business.com" });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("not_configured");
  });
});

describe("POST /v1/auth/login", () => {
  it("returns 202 whether or not the email has an account", async () => {
    const res = await post("/v1/auth/login", { email: "nobody@business.com" });
    expect(res.statusCode).toBe(202);
    expect(t.sent.at(-1)!.kind).toBe("signup");
  });
});

describe("rate limits", () => {
  it("allows one link a minute per email, with retry_after", async () => {
    expect((await post("/v1/auth/login", { email: "a@business.com" })).statusCode).toBe(202);
    t.advance(20_000);
    const res = await post("/v1/auth/link/resend", { email: "a@business.com" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({ code: "rate_limited", retry_after: 40 });
    t.advance(41_000);
    expect((await post("/v1/auth/link/resend", { email: "a@business.com" })).statusCode).toBe(202);
  });

  it("allows 5 links an hour per email", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await post("/v1/auth/login", { email: "b@business.com" })).statusCode).toBe(202);
      t.advance(61_000);
    }
    const res = await post("/v1/auth/login", { email: "b@business.com" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error.retry_after).toBeGreaterThan(0);
  });
});

describe("GET /v1/auth/verify", () => {
  it("creates the user, sets the session cookie and opens Connect Facebook", async () => {
    const { res, cookie } = await signIn();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB}/setup/connect`);
    expect(cookie.startsWith("thrive_session=")).toBe(true);
    expect(String(res.headers["set-cookie"])).toMatch(/HttpOnly/i);
    expect(t.mem.users.size).toBe(1);
  });

  it("opens the screen for the user's saved step", async () => {
    const first = await signIn();
    const me = (await t.app.inject({ method: "GET", url: "/v1/me", headers: { cookie: first.cookie } })).json();
    t.mem.setStep(me.user.id, "budget");
    t.advance(2 * 60_000);
    const again = await signIn();
    expect(again.res.headers.location).toBe(`${WEB}/setup/budget`);
  });

  it("sends a used link to Log in with link_expired", async () => {
    await post("/v1/auth/signup", { email: "owner@business.com" });
    const url = `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}`;
    expect((await t.app.inject({ method: "GET", url })).statusCode).toBe(302);
    const second = await t.app.inject({ method: "GET", url });
    expect(second.headers.location).toBe(`${WEB}/login?error=link_expired`);
    expect(second.headers["set-cookie"]).toBeUndefined();
  });

  it("sends an expired link to Log in with link_expired", async () => {
    await post("/v1/auth/signup", { email: "owner@business.com" });
    t.advance(15 * 60_000 + 1);
    const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
    expect(res.headers.location).toBe(`${WEB}/login?error=link_expired`);
  });

  it("turns off older unused links once one is used", async () => {
    await post("/v1/auth/login", { email: "owner@business.com" });
    t.advance(61_000);
    await post("/v1/auth/login", { email: "owner@business.com" });
    const [older, newer] = t.sent.map((s) => `/v1/auth/verify?token=${tokenFrom(s.link)}`);
    expect((await t.app.inject({ method: "GET", url: newer! })).headers.location).toBe(`${WEB}/setup/connect`);
    expect((await t.app.inject({ method: "GET", url: older! })).headers.location).toBe(`${WEB}/login?error=link_expired`);
  });

  it("rejects a made-up token", async () => {
    const res = await t.app.inject({ method: "GET", url: "/v1/auth/verify?token=not-a-real-token-at-all" });
    expect(res.headers.location).toBe(`${WEB}/login?error=link_expired`);
  });
});

describe("GET /v1/me", () => {
  it("returns the user, business and onboarding step", async () => {
    const { cookie } = await signIn();
    const res = await t.app.inject({ method: "GET", url: "/v1/me", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      user: { email: "owner@business.com" },
      business: null,
      onboarding: { step: "connect_facebook", can_go_back: false },
    });
  });

  it("returns 401 not_signed_in without a session", async () => {
    const res = await t.app.inject({ method: "GET", url: "/v1/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("not_signed_in");
  });

  it("returns 401 for a tampered cookie", async () => {
    const res = await t.app.inject({ method: "GET", url: "/v1/me", headers: { cookie: "thrive_session=u1.fakesig" } });
    expect(res.statusCode).toBe(401);
  });
});

describe("POST /v1/auth/logout", () => {
  it("clears the cookie and returns 204", async () => {
    const { cookie } = await signIn();
    const res = await post("/v1/auth/logout", undefined, cookie);
    expect(res.statusCode).toBe(204);
    expect(String(res.headers["set-cookie"])).toMatch(/thrive_session=;/);
  });
});
