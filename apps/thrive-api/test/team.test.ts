import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cookieFrom, TEAM_EMAIL, testApp, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;

beforeEach(async () => {
  t = await testApp();
});
afterEach(async () => {
  await t.app.close();
});

async function teamCookie(email = TEAM_EMAIL): Promise<string> {
  await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email } });
  const link = t.sent.at(-1)!.link;
  const res = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(link)}` });
  return cookieFrom(res.headers["set-cookie"]);
}

async function owner(email: string, name: string | null) {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email } });
  const v = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  const user = [...t.mem.users.values()].find((u) => u.email === email)!;
  if (name) await t.biz.store.saveBusiness(user.id, { name, presence: "example.com", phone: null });
  return { user, cookie: cookieFrom(v.headers["set-cookie"]) };
}

describe("team sign-in", () => {
  it("emails a team link to an address on the list and signs in with it", async () => {
    const res = await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: "Staff@Thrive.com" } });
    expect(res.statusCode).toBe(202);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({ to: TEAM_EMAIL, kind: "team" });
    expect(t.sent[0]!.link).toMatch(/^http:\/\/team\.test\/api\/v1\/team\/auth\/verify\?token=/);

    const verify = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
    expect(verify.statusCode).toBe(302);
    expect(verify.headers.location).toBe("http://team.test/companies");
    const cookie = cookieFrom(verify.headers["set-cookie"]);
    expect(cookie).toMatch(/^thrive_team=/);
    const me = await t.app.inject({ method: "GET", url: "/v1/team/me", headers: { cookie } });
    expect(me.json()).toEqual({ account_type: "team", email: TEAM_EMAIL, role: "admin", environment: "staging", can_reset_data: true });
    // No owner account is made for staff.
    expect(t.mem.users.size).toBe(0);
  });

  it("answers the same for an address not on the list, and sends nothing", async () => {
    const res = await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: "someone@else.com" } });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ sent: true });
    expect(t.sent).toHaveLength(0);
  });

  it("works once", async () => {
    await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
    const url = `/v1/team/auth/verify?token=${tokenFrom(t.sent[0]!.link)}`;
    await t.app.inject({ method: "GET", url });
    const again = await t.app.inject({ method: "GET", url });
    expect(again.headers.location).toMatch(/^http:\/\/team\.test\/login\?error=link_expired$/);
  });

  it("refuses a team link on the owner verify route, so it can't make an account", async () => {
    await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
    const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
    expect(res.headers.location).toMatch(/\/login\?error=link_expired$/);
    expect(t.mem.users.size).toBe(0);
  });

  it("refuses an owner link on the team verify route", async () => {
    await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: TEAM_EMAIL } });
    const res = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
    expect(res.headers.location).toMatch(/^http:\/\/team\.test\/login\?error=link_expired$/);
  });

  it("signs out someone taken off the list", async () => {
    const cookie = await teamCookie();
    t.app.deps.teamMembers = [];
    expect((await t.app.inject({ method: "GET", url: "/v1/team/me", headers: { cookie } })).statusCode).toBe(401);
  });

  it("doesn't open owner routes with a team session", async () => {
    const cookie = await teamCookie();
    expect(cookie).toMatch(/^thrive_team=/);
    expect((await t.app.inject({ method: "GET", url: "/v1/me", headers: { cookie } })).statusCode).toBe(401);
  });

  it("doesn't open with an owner's session", async () => {
    const { cookie: ownerCookie } = await owner("owner@cafe.com", "Cafe");
    expect(ownerCookie).toMatch(/^thrive_session=/);
    expect((await t.app.inject({ method: "GET", url: "/v1/team/companies", headers: { cookie: ownerCookie } })).statusCode).toBe(401);
  });
});

describe("GET /v1/team/companies", () => {
  it("lists every owner account, with or without a business", async () => {
    await owner("a@kitchen.com", "Thrive Kitchen");
    await owner("b@new.com", null);
    const cookie = await teamCookie();
    const res = await t.app.inject({ method: "GET", url: "/v1/team/companies", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.has_more).toBe(false);
    expect(body.companies.map((c: { owner_email: string; name: string | null }) => [c.owner_email, c.name])).toEqual([
      ["b@new.com", null],
      ["a@kitchen.com", "Thrive Kitchen"],
    ]);
    expect(body.companies[1]).toMatchObject({ step: "business", places_kept: 0, budget: null, facebook: null, last_lookup: null });
  });

  it("searches by business name or email", async () => {
    await owner("a@kitchen.com", "Thrive Kitchen");
    await owner("b@bakery.com", "Corner Bakery");
    const cookie = await teamCookie();
    const res = await t.app.inject({ method: "GET", url: "/v1/team/companies?q=bakery", headers: { cookie } });
    expect(res.json().companies.map((c: { name: string }) => c.name)).toEqual(["Corner Bakery"]);
  });

  it("needs a team session", async () => {
    expect((await t.app.inject({ method: "GET", url: "/v1/team/companies" })).statusCode).toBe(401);
  });
});

describe("company counts and filters", () => {
  it("counts setup done and still in setup, and filters by them", async () => {
    const { user } = await owner("a@kitchen.com", "Thrive Kitchen");
    await owner("b@bakery.com", "Corner Bakery");
    t.mem.setStep(user.id, "ready");
    const cookie = await teamCookie();
    const all = (await t.app.inject({ method: "GET", url: "/v1/team/companies", headers: { cookie } })).json();
    expect(all.counts).toEqual({ all: 2, done: 1, setup: 1, help: 0 });
    const done = (await t.app.inject({ method: "GET", url: "/v1/team/companies?filter=done", headers: { cookie } })).json();
    expect(done.companies.map((c: { name: string }) => c.name)).toEqual(["Thrive Kitchen"]);
  });
});

describe("help requests", () => {
  async function ask(cookie: string, reason = "no_ad_account") {
    const res = await t.app.inject({
      method: "POST",
      url: "/v1/support/requests",
      headers: { cookie },
      payload: { reason, name: "Mario Pérez", phone: "(407) 555-0132" },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  it("lists owners waiting on us first, with their request, and filters and counts them", async () => {
    const asker = await owner("a@tako.com", "Tako Cheena");
    await owner("b@bakery.com", "Corner Bakery");
    await ask(asker.cookie);
    const cookie = await teamCookie();
    const all = (await t.app.inject({ method: "GET", url: "/v1/team/companies", headers: { cookie } })).json();
    expect(all.counts.help).toBe(1);
    // Newest first would put the bakery on top; the owner who asked for help comes first instead.
    expect(all.companies.map((c: { name: string }) => c.name)).toEqual(["Tako Cheena", "Corner Bakery"]);
    expect(all.companies[0]).toMatchObject({
      open_help: 1,
      help: { reason: "no_ad_account", name: "Mario Pérez", channel: "phone", contact: "+14075550132", step: "business", handled_at: null },
    });
    expect(all.companies[1]).toMatchObject({ open_help: 0, help: null });
    const help = (await t.app.inject({ method: "GET", url: "/v1/team/companies?filter=help", headers: { cookie } })).json();
    expect(help.companies.map((c: { name: string }) => c.name)).toEqual(["Tako Cheena"]);
  });

  it("marks a request handled, by whom, and it leaves the open list", async () => {
    const asker = await owner("a@tako.com", "Tako Cheena");
    const id = await ask(asker.cookie);
    const cookie = await teamCookie();
    const res = await t.app.inject({ method: "POST", url: `/v1/team/companies/${asker.user.id}/help/${id}/handled`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json().help).toMatchObject({ id, handled_by: TEAM_EMAIL, handled_at: expect.any(String) });
    const list = (await t.app.inject({ method: "GET", url: "/v1/team/companies", headers: { cookie } })).json();
    expect(list.counts.help).toBe(0);
    expect(list.companies[0]).toMatchObject({ open_help: 0, help: { id, handled_by: TEAM_EMAIL } });
    const detail = (await t.app.inject({ method: "GET", url: `/v1/team/companies/${asker.user.id}`, headers: { cookie } })).json();
    expect(detail.help_requests).toEqual([expect.objectContaining({ id, reason: "no_ad_account", handled_by: TEAM_EMAIL })]);
  });

  it("404s a request of another company, and needs a team session", async () => {
    const asker = await owner("a@tako.com", "Tako Cheena");
    const other = await owner("b@bakery.com", "Corner Bakery");
    const id = await ask(asker.cookie);
    const cookie = await teamCookie();
    const wrong = await t.app.inject({ method: "POST", url: `/v1/team/companies/${other.user.id}/help/${id}/handled`, headers: { cookie } });
    expect(wrong.statusCode).toBe(404);
    const anon = await t.app.inject({ method: "POST", url: `/v1/team/companies/${asker.user.id}/help/${id}/handled`, headers: { cookie: asker.cookie } });
    expect(anon.statusCode).toBe(401);
  });
});

describe("GET /v1/team/companies/:id", () => {
  it("returns the business, places and crawl runs, with nothing made up for what isn't stored", async () => {
    const { user } = await owner("a@kitchen.com", "Thrive Kitchen");
    const b = (await t.biz.store.getBusiness(user.id))!;
    const l = await t.biz.store.createLookup(b.id, { query: "Thrive Kitchen", hint: null, attempt: 1, checks: [] });
    await t.biz.store.updateLookup(l.id, {
      status: "done",
      costMicros: 710_000,
      crawl: { steps: [{ clue: "x", from: null, did: "read" }], pages_read: 38, stopped_by: null },
      usage: { web_search_requests: 4 },
    });
    const cookie = await teamCookie();
    const res = await t.app.inject({ method: "GET", url: `/v1/team/companies/${user.id}`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ name: "Thrive Kitchen", owner_email: "a@kitchen.com", assets: [], past_ads: [] });
    // Only what the owner typed: no crawl or Meta facts were saved.
    expect(body.facts.every((f: { source: string }) => f.source === "owner")).toBe(true);
    expect(body.profile.find((p: { key: string }) => p.key === "business.name")).toMatchObject({ value: "Thrive Kitchen", source: "owner" });
    expect(body.runs).toEqual([
      expect.objectContaining({ type: "crawl", status: "done", cost_usd: 0.71, pages_read: 38, searches: 4, stopped_by: null }),
    ]);
    // The crawl's steps (what pages said) never leave the API.
    expect(JSON.stringify(body)).not.toContain('"steps"');
  });

  it("shows what the owner typed on Find your business", async () => {
    const { user } = await owner("a@tako.com", "Tako Cheena");
    t.biz.identities.set(user.id, {
      description: "Mexican restaurant", city: "Orlando", category: null, website: null, phone: null, logoUrl: null, socials: null, identifiedAt: new Date(),
    });
    const cookie = await teamCookie();
    const body = (await t.app.inject({ method: "GET", url: `/v1/team/companies/${user.id}`, headers: { cookie } })).json();
    expect(body).toMatchObject({ description: "Mexican restaurant", city: "Orlando", help_requests: [] });
    const owned = body.facts.filter((f: { source: string }) => f.source === "owner").map((f: { key: string; value: unknown }) => [f.key, f.value]);
    expect(owned).toEqual(expect.arrayContaining([["business.category", "Mexican restaurant"], ["area.served", "Orlando"]]));
  });

  it("404s an unknown id and needs a team session", async () => {
    const cookie = await teamCookie();
    expect((await t.app.inject({ method: "GET", url: "/v1/team/companies/nope", headers: { cookie } })).statusCode).toBe(404);
    expect((await t.app.inject({ method: "GET", url: "/v1/team/companies/nope" })).statusCode).toBe(401);
  });
});

describe("team roster from config", () => {
  it("has one admin when TEAM_ADMIN_EMAIL is set, nobody when it isn't", async () => {
    const { teamRoster } = await import("../src/lib/access.js");
    const { loadEnv } = await import("../src/env.js");
    expect(teamRoster(" Admin@Thrive.com ")).toEqual([{ email: "admin@thrive.com", role: "admin" }]);
    expect(teamRoster(undefined)).toEqual([]);
    const base = { DATABASE_URL: "postgresql://x/db", REDIS_URL: "redis://x", SESSION_SECRET: "s".repeat(32), TOKEN_ENC_KEY: "a".repeat(64), APP_URL: "http://api.test", WEB_URL: "http://web.test" } as NodeJS.ProcessEnv;
    expect(loadEnv({ ...base, TEAM_ADMIN_EMAIL: "" }).TEAM_ADMIN_EMAIL).toBeUndefined();
    expect(loadEnv({ ...base, TEAM_ADMIN_EMAIL: "Admin@Thrive.com" }).TEAM_ADMIN_EMAIL).toBe("admin@thrive.com");
  });
});

describe("POST /v1/team/admin/reset-data", () => {
  it("wipes every owner account on staging, and the admin stays signed in", async () => {
    await owner("a@kitchen.com", "Thrive Kitchen");
    await owner("b@new.com", null);
    const cookie = await teamCookie();
    const me = await t.app.inject({ method: "GET", url: "/v1/team/me", headers: { cookie } });
    expect(me.json()).toMatchObject({ environment: "staging", can_reset_data: true });

    const res = await t.app.inject({ method: "POST", url: "/v1/team/admin/reset-data", headers: { cookie }, payload: { confirm: "RESET" } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted_accounts: 2 });
    const list = await t.app.inject({ method: "GET", url: "/v1/team/companies", headers: { cookie } });
    expect(list.json().companies).toEqual([]);
  });

  it("needs the typed confirmation", async () => {
    await owner("a@kitchen.com", "Thrive Kitchen");
    const cookie = await teamCookie();
    const res = await t.app.inject({ method: "POST", url: "/v1/team/admin/reset-data", headers: { cookie }, payload: {} });
    expect(res.statusCode).toBe(422);
    expect(t.mem.users.size).toBe(1);
  });

  it("doesn't exist on production", async () => {
    await owner("a@kitchen.com", "Thrive Kitchen");
    const cookie = await teamCookie();
    t.app.deps.deployEnv = "production";
    const me = await t.app.inject({ method: "GET", url: "/v1/team/me", headers: { cookie } });
    expect(me.json()).toMatchObject({ environment: "production", can_reset_data: false });
    const res = await t.app.inject({ method: "POST", url: "/v1/team/admin/reset-data", headers: { cookie }, payload: { confirm: "RESET" } });
    expect(res.statusCode).toBe(404);
    expect(t.mem.users.size).toBe(1);
  });

  it("refuses without a team session, even an owner's", async () => {
    const { cookie } = await owner("a@kitchen.com", "Thrive Kitchen");
    const res = await t.app.inject({ method: "POST", url: "/v1/team/admin/reset-data", headers: { cookie }, payload: { confirm: "RESET" } });
    expect(res.statusCode).toBe(401);
    expect(t.mem.users.size).toBe(1);
  });

  it("defaults to production when DEPLOY_ENV isn't set", async () => {
    const { loadEnv } = await import("../src/env.js");
    const base = { DATABASE_URL: "postgresql://x/db", REDIS_URL: "redis://x", SESSION_SECRET: "s".repeat(32), TOKEN_ENC_KEY: "a".repeat(64), APP_URL: "http://api.test", WEB_URL: "http://web.test" } as NodeJS.ProcessEnv;
    expect(loadEnv(base).DEPLOY_ENV).toBe("production");
  });
});
