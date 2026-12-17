import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encrypt } from "../src/lib/crypto.js";
import { formatMoney, minorDigits, niceRound, suggestedWeekly } from "../src/lib/budget.js";
import { MetaError } from "../src/lib/meta.js";
import { cookieFrom, testApp, TOKEN_KEY, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let cookie: string;
let userId: string;

/** Signs in on the budget step with an ad account picked and a business saved. */
async function signIn(currency = "USD") {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
  cookie = cookieFrom(res.headers["set-cookie"]);
  userId = [...t.mem.users.keys()][0]!;
  t.mem.connections.set(userId, {
    metaUserId: "meta-user-1",
    accessTokenEnc: encrypt("token-1", TOKEN_KEY),
    adAccountId: "act_1",
    adAccountName: "Thrive ads",
    adAccountCurrency: currency,
    pageId: "p1",
    pageName: "Thrive",
  });
  await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
  t.mem.setStep(userId, "budget");
}

beforeEach(async () => {
  t = await testApp();
  await signIn();
});
afterEach(async () => {
  await t.app.close();
});

const req = (method: "GET" | "PUT" | "POST", url: string, payload?: object, headers: Record<string, string> = {}) =>
  t.app.inject({ method, url, payload, headers: { cookie, ...headers } });

describe("GET /v1/budget", () => {
  it("suggests an amount in the ad account's currency, with Meta's weekly minimum", async () => {
    const res = await req("GET", "/v1/budget");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ weekly_amount_cents: null, suggested_cents: 10000, min_cents: 700, currency: "USD" });
    expect(t.meta.minDailyCalls).toEqual(["act_1"]);
  });

  it("returns the saved amount when they come back", async () => {
    await req("PUT", "/v1/budget", { weekly_amount_cents: 25000 });
    t.mem.setStep(userId, "budget");
    expect((await req("GET", "/v1/budget")).json().weekly_amount_cents).toBe(25000);
  });

  it("uses whole units in zero-decimal currencies", async () => {
    t.mem.connections.get(userId)!.adAccountCurrency = "JPY";
    t.meta.minDaily = 150;
    const body = (await req("GET", "/v1/budget")).json();
    expect(body).toMatchObject({ currency: "JPY", min_cents: 1050, suggested_cents: 20000 });
  });

  it("falls back to 1.00 a day when Meta doesn't answer", async () => {
    t.meta.minDailyError = new MetaError("down", 500, null, false);
    expect((await req("GET", "/v1/budget")).json()).toMatchObject({ min_cents: 700, suggested_cents: 10000 });
  });

  it("needs a session and a picked ad account", async () => {
    expect((await t.app.inject({ method: "GET", url: "/v1/budget" })).statusCode).toBe(401);
    t.mem.connections.get(userId)!.adAccountId = null;
    const res = await req("GET", "/v1/budget");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("not_connected");
  });
});

describe("PUT /v1/budget", () => {
  it("saves the weekly budget in the ad account's currency and moves to setting up", async () => {
    t.mem.connections.get(userId)!.adAccountCurrency = "EUR";
    const res = await req("PUT", "/v1/budget", { weekly_amount_cents: 10000 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ weekly_amount_cents: 10000, currency: "EUR", step: "setting_up" });
    expect(t.biz.budgets.get(userId)).toMatchObject({ weeklyCents: 10000, currency: "EUR" });
    expect(t.mem.users.get(userId)!.step).toBe("setting_up");
    expect((await req("GET", "/v1/me")).json().onboarding).toEqual({ step: "setting_up", can_go_back: false });
  });

  it("refuses less than Meta's minimum, saying the minimum", async () => {
    t.meta.minDaily = 500;
    const res = await req("PUT", "/v1/budget", { weekly_amount_cents: 3000 });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toEqual({
      code: "amount_too_low",
      message: "Meta needs at least $35 a week for this ad account.",
      field: "weekly_amount_cents",
      min_cents: 3500,
      currency: "USD",
    });
    expect(t.mem.users.get(userId)!.step).toBe("budget");
  });

  it.each([
    [{ weekly_amount_cents: 0 }],
    [{ weekly_amount_cents: -100 }],
    [{ weekly_amount_cents: 10.5 }],
    [{ weekly_amount_cents: "100" }],
    [{}],
    [{ weekly_amount_cents: 1_000_000_000 }],
    [{ weekly_amount_cents: null }],
    [{ weekly_amount_cents: 28.999999999999996 }],
    [{ weekly_amount_cents: 1e21 }],
    [{ weekly_amount_cents: [10000] }],
  ])("refuses %j as amount_invalid", async (body) => {
    const res = await req("PUT", "/v1/budget", body);
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: "amount_invalid", field: "weekly_amount_cents" });
  });

  it("starts once on a double tap with the same Idempotency-Key", async () => {
    const first = await req("PUT", "/v1/budget", { weekly_amount_cents: 10000 }, { "idempotency-key": "tap-1" });
    const again = await req("PUT", "/v1/budget", { weekly_amount_cents: 10000 }, { "idempotency-key": "tap-1" });
    expect(first.statusCode).toBe(200);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(first.json());
  });

  it("refuses a new request once setting up has started", async () => {
    await req("PUT", "/v1/budget", { weekly_amount_cents: 10000 }, { "idempotency-key": "tap-1" });
    const res = await req("PUT", "/v1/budget", { weekly_amount_cents: 20000 }, { "idempotency-key": "tap-2" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("wrong_step");
    expect(t.biz.budgets.get(userId)!.weeklyCents).toBe(10000);
  });

  it("is only open on the budget step", async () => {
    t.mem.setStep(userId, "business");
    const res = await req("PUT", "/v1/budget", { weekly_amount_cents: 10000 });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("wrong_step");
  });
});

describe("Back from the budget step", () => {
  it("returns to Your business and keeps the saved places", async () => {
    expect((await req("POST", "/v1/setup/back")).json()).toEqual({ step: "business" });
  });

  it("isn't offered once setting up has started", async () => {
    await req("PUT", "/v1/budget", { weekly_amount_cents: 10000 });
    expect((await req("POST", "/v1/setup/back")).statusCode).toBe(409);
  });
});

describe("budget helpers", () => {
  it("knows each currency's minor unit", () => {
    expect(minorDigits("USD")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
    expect(minorDigits("NOPE")).toBe(2);
  });

  it("rounds suggestions to amounts people type", () => {
    expect([1, 3, 7, 98, 120, 600, 9800].map(niceRound)).toEqual([1, 5, 10, 100, 200, 1000, 10000]);
    expect(suggestedWeekly(700, "USD")).toBe(10000);
    expect(suggestedWeekly(1050, "JPY")).toBe(20000);
  });

  it("formats money without needless decimals", () => {
    expect(formatMoney(3500, "USD")).toBe("$35");
    expect(formatMoney(3550, "USD")).toBe("$35.50");
    expect(formatMoney(1050, "JPY")).toBe("¥1,050");
    expect(formatMoney(10000, "BRL")).toBe("R$100");
  });
});
