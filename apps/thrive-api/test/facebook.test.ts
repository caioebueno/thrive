import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decrypt } from "../src/lib/crypto.js";
import { MetaError } from "../src/lib/meta.js";
import { account, cookieFrom, page, testApp, TOKEN_KEY, tokenFrom, WEB } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let cookie: string;
let userId: string;

beforeEach(async () => {
  t = await testApp();
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
  cookie = cookieFrom(res.headers["set-cookie"]);
  userId = [...t.mem.users.keys()][0]!;
  // "Your business" comes first; these tests start on Connect Facebook.
  t.mem.setStep(userId, "connect_facebook");
});
afterEach(async () => {
  await t.app.close();
});

const req = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, withCookie = true) =>
  t.app.inject({ method, url, payload, headers: withCookie ? { cookie } : {} });

async function connect(code = "abc") {
  const { auth_url } = (await req("POST", "/v1/facebook/connect")).json();
  const state = new URL(auth_url).searchParams.get("state")!;
  return req("GET", `/v1/facebook/callback?code=${code}&state=${encodeURIComponent(state)}`);
}

describe("POST /v1/facebook/connect", () => {
  it("returns the Facebook Login for Business URL with the config and a redirect to the web app", async () => {
    const res = await req("POST", "/v1/facebook/connect");
    expect(res.statusCode).toBe(200);
    const url = new URL(res.json().auth_url);
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/v21.0/dialog/oauth");
    expect(url.searchParams.get("client_id")).toBe("app-1");
    expect(url.searchParams.get("config_id")).toBe("config-1");
    expect(url.searchParams.get("redirect_uri")).toBe(`${WEB}/api/v1/facebook/callback`);
    expect(url.searchParams.get("state")).toBeTruthy();
  });

  it("needs a login", async () => {
    expect((await req("POST", "/v1/facebook/connect", undefined, false)).statusCode).toBe(401);
  });

  it("returns 503 not_configured without the Meta keys", async () => {
    await t.app.close();
    t = await testApp({ meta: null });
    await t.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: "a@business.com" } });
    const v = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
    cookie = cookieFrom(v.headers["set-cookie"]);
    const res = await req("POST", "/v1/facebook/connect");
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("not_configured");
  });
});

describe("GET /v1/facebook/callback", () => {
  it("stores the token encrypted, moves to pick_assets and opens Pick", async () => {
    const res = await connect("code-1");
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB}/setup/pick`);
    expect(t.meta.codes[0]).toEqual({ code: "code-1", redirectUri: `${WEB}/api/v1/facebook/callback` });
    const c = t.mem.connections.get(userId)!;
    expect(c.accessTokenEnc).not.toContain("token-for");
    expect(decrypt(c.accessTokenEnc, TOKEN_KEY)).toBe("token-for-code-1");
    expect(t.mem.users.get(userId)!.step).toBe("pick_assets");
  });

  it("sends a cancel on Facebook to Connect failed with reason=denied", async () => {
    const res = await req("GET", "/v1/facebook/callback?error=access_denied&error_reason=user_denied");
    expect(res.headers.location).toBe(`${WEB}/setup/connect?reason=denied`);
  });

  it("sends an unchecked ad account permission to reason=missing_permissions and saves nothing", async () => {
    t.meta.granted = ["pages_show_list"];
    const res = await connect();
    expect(res.headers.location).toBe(`${WEB}/setup/connect?reason=missing_permissions`);
    expect(t.mem.connections.size).toBe(0);
    expect(t.mem.users.get(userId)!.step).toBe("connect_facebook");
  });

  it("sends a Meta failure to reason=meta_error", async () => {
    t.meta.exchangeError = new MetaError("down", 500, 2, false);
    expect((await connect()).headers.location).toBe(`${WEB}/setup/connect?reason=meta_error`);
  });

  it("rejects a forged or missing state", async () => {
    expect((await req("GET", "/v1/facebook/callback?code=x&state=forged")).headers.location).toBe(
      `${WEB}/setup/connect?reason=expired`,
    );
    expect(t.meta.codes).toHaveLength(0);
  });

  it("rejects a state made for another user", async () => {
    const { auth_url } = (await req("POST", "/v1/facebook/connect")).json();
    const state = new URL(auth_url).searchParams.get("state")!;
    t.advance(2 * 60_000);
    await t.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: "other@business.com" } });
    const v = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
    const other = cookieFrom(v.headers["set-cookie"]);
    const res = await t.app.inject({
      method: "GET",
      url: `/v1/facebook/callback?code=x&state=${encodeURIComponent(state)}`,
      headers: { cookie: other },
    });
    expect(res.headers.location).toBe(`${WEB}/setup/connect?reason=expired`);
  });

  it("rejects a state older than 15 minutes", async () => {
    const { auth_url } = (await req("POST", "/v1/facebook/connect")).json();
    t.advance(16 * 60_000);
    const state = new URL(auth_url).searchParams.get("state")!;
    const res = await req("GET", `/v1/facebook/callback?code=x&state=${encodeURIComponent(state)}`);
    expect(res.headers.location).toBe(`${WEB}/setup/connect?reason=expired`);
  });

  it("sends a logged-out browser to Log in", async () => {
    const res = await req("GET", "/v1/facebook/callback?code=x&state=y", undefined, false);
    expect(res.headers.location).toBe(`${WEB}/login?error=not_signed_in`);
  });
});

describe("GET /v1/facebook/assets", () => {
  it("lists ad accounts by most recent spend, pages, and nothing missing", async () => {
    t.meta.adAccounts = [
      account({ id: "act_2", name: "Caio Bueno personal", amountSpentCents: 0 }),
      account({ id: "act_1", name: "Thrive" }),
    ];
    t.meta.lastSpend.set("act_1", new Date("2026-12-13T00:00:00Z"));
    await connect();
    const res = await req("GET", "/v1/facebook/assets");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ad_accounts.map((a: { id: string }) => a.id)).toEqual(["act_1", "act_2"]);
    expect(body.ad_accounts[0]).toMatchObject({
      currency: "USD",
      last_spend_at: "2026-12-13T00:00:00.000Z",
      has_payment_method: true,
      payment_label: "Visa ending 4242",
      can_advertise: true,
    });
    expect(body.pages).toEqual([{ id: "p1", name: "Thrive", followers: 2140, can_advertise: true }]);
    expect(body.missing).toEqual([]);
    expect(body.create_links.payment_method).toContain("asset_id=1");
  });

  it("reports a missing page and ad account", async () => {
    t.meta.adAccounts = [];
    t.meta.pages = [];
    await connect();
    expect((await req("GET", "/v1/facebook/assets")).json().missing).toEqual(["page", "ad_account"]);
  });

  it("reports a missing payment method", async () => {
    t.meta.adAccounts = [account({ hasPaymentMethod: false, paymentLabel: null })];
    await connect();
    expect((await req("GET", "/v1/facebook/assets")).json().missing).toEqual(["payment_method"]);
  });

  it("marks read-only ad accounts and Pages, and treats them as missing when nothing else is there", async () => {
    t.meta.adAccounts = [account({ canAdvertise: false })];
    t.meta.pages = [page({ canAdvertise: false })];
    await connect();
    const body = (await req("GET", "/v1/facebook/assets")).json();
    expect(body.ad_accounts[0]).toMatchObject({ can_advertise: false, read_only: true });
    expect(body.pages[0]).toMatchObject({ can_advertise: false });
    expect(body.missing).toEqual(["page", "ad_account"]);
  });

  it("treats a disabled ad account as missing", async () => {
    t.meta.adAccounts = [account({ accountStatus: 2 })];
    await connect();
    expect((await req("GET", "/v1/facebook/assets")).json().missing).toEqual(["ad_account"]);
  });

  it("returns 401 meta_reconnect when the Facebook token stopped working", async () => {
    await connect();
    t.meta.assetsError = new MetaError("expired", 400, 190, true);
    const res = await req("GET", "/v1/facebook/assets");
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("meta_reconnect");
  });

  it("returns 502 meta_error when Facebook is down", async () => {
    await connect();
    t.meta.assetsError = new MetaError("down", 500, 2, false);
    expect((await req("GET", "/v1/facebook/assets")).json().error.code).toBe("meta_error");
  });

  it("returns 409 not_connected before connecting", async () => {
    expect((await req("GET", "/v1/facebook/assets")).json().error.code).toBe("not_connected");
  });
});

describe("PUT /v1/facebook/selection", () => {
  it("saves the account and page and moves to the budget", async () => {
    await connect();
    const res = await req("PUT", "/v1/facebook/selection", { ad_account_id: "act_1", page_id: "p1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ step: "budget" });
    expect(t.mem.connections.get(userId)).toMatchObject({
      adAccountId: "act_1",
      adAccountCurrency: "USD",
      pageId: "p1",
      pageName: "Thrive",
    });
    expect(t.mem.users.get(userId)!.step).toBe("budget");
  });

  it("refuses a read-only ad account or Page", async () => {
    t.meta.adAccounts = [account(), account({ id: "act_2", canAdvertise: false })];
    t.meta.pages = [page(), page({ id: "p2", canAdvertise: false })];
    await connect();
    for (const sel of [{ ad_account_id: "act_2", page_id: "p1" }, { ad_account_id: "act_1", page_id: "p2" }]) {
      const res = await req("PUT", "/v1/facebook/selection", sel);
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe("read_only");
    }
    expect(t.mem.users.get(userId)!.step).toBe("pick_assets");
  });

  it("returns 422 missing for an account without a card", async () => {
    t.meta.adAccounts = [account({ hasPaymentMethod: false })];
    await connect();
    const res = await req("PUT", "/v1/facebook/selection", { ad_account_id: "act_1", page_id: "p1" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: "missing", missing: ["payment_method"] });
    expect(t.mem.users.get(userId)!.step).toBe("pick_assets");
  });

  it("rejects ids that aren't in the person's Facebook", async () => {
    await connect();
    const res = await req("PUT", "/v1/facebook/selection", { ad_account_id: "act_999", page_id: "p1" });
    expect(res.json().error.code).toBe("invalid_selection");
  });

  it("returns 409 wrong_step before Facebook is connected", async () => {
    const res = await req("PUT", "/v1/facebook/selection", { ad_account_id: "act_1", page_id: "p1" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("wrong_step");
  });
});

describe("DELETE /v1/facebook", () => {
  it("revokes in Facebook, removes the token and goes back to Connect", async () => {
    await connect("c9");
    const res = await req("DELETE", "/v1/facebook");
    expect(res.statusCode).toBe(204);
    expect(t.meta.revoked).toEqual(["token-for-c9"]);
    expect(t.mem.connections.size).toBe(0);
    expect(t.mem.users.get(userId)!.step).toBe("connect_facebook");
  });
});

describe("reconnecting", () => {
  it("replaces the token and keeps the person on Pick", async () => {
    await connect("first");
    t.advance(1000);
    const res = await connect("second");
    expect(res.headers.location).toBe(`${WEB}/setup/pick`);
    expect(decrypt(t.mem.connections.get(userId)!.accessTokenEnc, TOKEN_KEY)).toBe("token-for-second");
  });

  it("doesn't move someone already past Pick back", async () => {
    await connect();
    await req("PUT", "/v1/facebook/selection", { ad_account_id: "act_1", page_id: "p1" });
    await connect("again");
    expect(t.mem.users.get(userId)!.step).toBe("budget");
  });
});

