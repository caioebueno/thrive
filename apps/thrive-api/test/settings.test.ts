import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encrypt } from "../src/lib/crypto.js";
import type { Candidate } from "../src/lib/channels.js";
import { account, cookieFrom, page, testApp, TOKEN_KEY, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let cookie: string;
let userId: string;
let businessId: string;

const site: Candidate = { kind: "website", name: "Your website", label: "Online orders", url: "https://thrivekitchen.com/", confidence: "high", origin: "input" };
const doordash: Candidate = { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://www.doordash.com/store/thrive", confidence: "high", origin: "input" };

/** Signs in an owner who finished setup: Facebook picked, business with two places, budget saved. */
async function signIn() {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
  cookie = cookieFrom(res.headers["set-cookie"]);
  userId = [...t.mem.users.keys()][0]!;
  t.mem.connections.set(userId, {
    metaUserId: "meta-user-1",
    accessTokenEnc: encrypt("token-1", TOKEN_KEY),
    adAccountId: "act_1",
    adAccountName: "Thrive",
    adAccountCurrency: "USD",
    pageId: "p1",
    pageName: "Thrive",
  });
  const b = await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
  businessId = b.id;
  await t.biz.store.addPlaces(b.id, null, [site, doordash]);
  await t.biz.store.confirmPlaces(b.id);
  await t.biz.store.saveBudget(userId, { weeklyCents: 8400, currency: "USD", requestKey: null, at: new Date() });
  t.mem.setStep(userId, "ready");
}

beforeEach(async () => {
  t = await testApp();
  await signIn();
});
afterEach(async () => {
  await t.app.close();
});

const req = (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  t.app.inject({ method, url, payload, headers: { cookie } });

describe("GET /v1/settings", () => {
  it("returns the Facebook choice, business, listed places and budget", async () => {
    const res = await req("GET", "/v1/settings");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.facebook).toEqual({
      connected: true,
      user_name: "Sam Owner",
      page: { id: "p1", name: "Thrive" },
      ad_account: { id: "act_1", name: "Thrive", currency: "USD" },
    });
    expect(body.business).toEqual({ name: "Thrive Kitchen" });
    expect(body.places.map((p: { name: string }) => p.name)).toEqual(["Your website", "DoorDash"]);
    expect(body.budget).toEqual({ weekly_amount_cents: 8400, currency: "USD", min_cents: 700 });
  });

  it("is only for owners who finished setup", async () => {
    t.mem.setStep(userId, "budget");
    expect((await req("GET", "/v1/settings")).statusCode).toBe(409);
  });

  it("needs a session", async () => {
    expect((await t.app.inject({ method: "GET", url: "/v1/settings" })).statusCode).toBe(401);
  });

  it("leaves the name out when Facebook doesn't give it", async () => {
    t.meta.userName = null;
    expect((await req("GET", "/v1/settings")).json().facebook.user_name).toBeNull();
  });
});

describe("PUT /v1/settings/facebook", () => {
  beforeEach(() => {
    t.meta.pages = [page(), page({ id: "p2", name: "Thrive Catering" })];
    t.meta.adAccounts = [
      account(),
      account({ id: "act_2", name: "Personal" }),
      account({ id: "act_3", name: "Old", hasPaymentMethod: false }),
      account({ id: "act_4", name: "Euro", currency: "EUR" }),
    ];
  });

  it("saves another page and keeps the ad account", async () => {
    const res = await req("PUT", "/v1/settings/facebook", { page_id: "p2" });
    expect(res.statusCode).toBe(200);
    expect(t.mem.connections.get(userId)).toMatchObject({ pageId: "p2", pageName: "Thrive Catering", adAccountId: "act_1" });
    expect(t.mem.users.get(userId)!.step).toBe("ready");
    expect(t.meta.campaigns).toEqual([]);
  });

  it("saves another ad account", async () => {
    await req("PUT", "/v1/settings/facebook", { ad_account_id: "act_2" });
    expect(t.mem.connections.get(userId)).toMatchObject({ adAccountId: "act_2", adAccountName: "Personal", pageId: "p1" });
  });

  it("refuses an account without a payment method", async () => {
    const res = await req("PUT", "/v1/settings/facebook", { ad_account_id: "act_3" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("missing");
    expect(t.mem.connections.get(userId)!.adAccountId).toBe("act_1");
  });

  it("refuses an account in another currency than the budget", async () => {
    const res = await req("PUT", "/v1/settings/facebook", { ad_account_id: "act_4" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("currency_mismatch");
  });

  it("refuses something the token can't see", async () => {
    expect((await req("PUT", "/v1/settings/facebook", { page_id: "p9" })).statusCode).toBe(422);
  });
});

describe("PUT /v1/settings/business", () => {
  it("renames without touching the places", async () => {
    const res = await req("PUT", "/v1/settings/business", { name: "  Thrive Cafe " });
    expect(res.json()).toEqual({ name: "Thrive Cafe" });
    expect((await t.biz.store.getBusiness(userId))!.name).toBe("Thrive Cafe");
    expect((await req("GET", "/v1/settings")).json().places).toHaveLength(2);
  });

  it("refuses an empty name", async () => {
    expect((await req("PUT", "/v1/settings/business", { name: " " })).statusCode).toBe(422);
  });
});

describe("PUT /v1/settings/places", () => {
  it("removes a place and puts it back on Undo", async () => {
    const [, dd] = await t.biz.store.listPlaces(businessId);
    let res = await req("PUT", "/v1/settings/places", { places: [{ id: dd!.id, listed: false }] });
    expect(res.json().places.map((p: { name: string }) => p.name)).toEqual(["Your website"]);
    res = await req("PUT", "/v1/settings/places", { places: [{ id: dd!.id, listed: true }] });
    expect(res.json().places).toHaveLength(2);
  });

  it("keeps the last place", async () => {
    const [web, dd] = await t.biz.store.listPlaces(businessId);
    await req("PUT", "/v1/settings/places", { places: [{ id: dd!.id, listed: false }] });
    const res = await req("PUT", "/v1/settings/places", { places: [{ id: web!.id, listed: false }] });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("last_place");
  });

  it("refuses a place that isn't theirs", async () => {
    expect((await req("PUT", "/v1/settings/places", { places: [{ id: "nope", listed: true }] })).statusCode).toBe(404);
  });
});

describe("Add a place", () => {
  it("checks a phone number at once and keeps it off the list until picked", async () => {
    const direct = await req("POST", "/v1/settings/places/find", { text: "(973) 555-0142" });
    expect(direct.statusCode).toBe(200);
    const found = direct.json().found;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "phone", listed: false });
    expect((await req("GET", "/v1/settings")).json().places).toHaveLength(2);
    const added = await req("PUT", "/v1/settings/places", { places: [{ id: found[0].id, listed: true }] });
    expect(added.json().places).toHaveLength(3);
  });

  it("looks a description up online and returns only the new finds", async () => {
    t.search.places = [doordash, { kind: "delivery_app", name: "Uber Eats", label: "Delivery", url: "https://www.ubereats.com/store/thrive", confidence: "high", origin: "search" } as Candidate];
    t.web.pages["https://www.ubereats.com/store/thrive"] = { html: "<title>Thrive Kitchen - Uber Eats</title>" };
    t.web.pages["https://www.doordash.com/store/thrive"] = { html: "<title>Thrive Kitchen - DoorDash</title>" };
    const res = await req("POST", "/v1/settings/places/find", { text: "we are on uber eats too" });
    expect(res.statusCode).toBe(202);
    const id = res.json().lookup_id;
    await t.idle();
    const poll = await req("GET", `/v1/settings/places/find/${id}`);
    expect(poll.json().status).toBe("done");
    expect(poll.json().found.map((p: { name: string }) => p.name)).toEqual(["Uber Eats"]);
    expect((await req("GET", "/v1/settings")).json().places).toHaveLength(2);
  });
});

describe("PUT /v1/settings/budget", () => {
  it("changes the weekly budget and keeps the step", async () => {
    const res = await req("PUT", "/v1/settings/budget", { weekly_amount_cents: 12000 });
    expect(res.statusCode).toBe(200);
    expect((await t.biz.store.getBudget(userId))!.weeklyCents).toBe(12000);
    expect(t.mem.users.get(userId)!.step).toBe("ready");
    expect(t.setupJobs).toHaveLength(0);
  });

  it("refuses less than Meta's weekly minimum", async () => {
    const res = await req("PUT", "/v1/settings/budget", { weekly_amount_cents: 600 });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: "amount_too_low", min_cents: 700 });
  });
});

describe("Facebook callback from Settings", () => {
  it("sends an owner who finished setup back to Settings", async () => {
    const connect = await req("POST", "/v1/facebook/connect");
    const state = new URL(connect.json().auth_url).searchParams.get("state")!;
    const res = await t.app.inject({
      method: "GET",
      url: `/v1/facebook/callback?code=abc&state=${encodeURIComponent(state)}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toMatch(/\/settings\?facebook=connected$/);
    expect(t.mem.users.get(userId)!.step).toBe("ready");
  });
});
