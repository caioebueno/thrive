import { describe, expect, it } from "vitest";
import { graphClient, MetaError } from "../src/lib/meta.js";

/** fetch that answers Graph paths from a table and records the URLs it was called with. */
function fakeFetch(routes: Record<string, (url: URL) => [number, unknown]>) {
  const calls: URL[] = [];
  const f = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const key = url.pathname.replace(/^\/v21\.0\//, "");
    const handler = routes[key];
    const [status, body] = handler ? handler(url) : [404, { error: { message: "no route", code: 803 } }];
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { f, calls };
}

const client = (f: typeof fetch) => graphClient({ appId: "app", appSecret: "secret", version: "v21.0", fetch: f });

describe("graphClient", () => {
  it("exchanges the code, then trades it for a long-lived token", async () => {
    const { f, calls } = fakeFetch({
      "oauth/access_token": (u) =>
        u.searchParams.get("grant_type") === "fb_exchange_token"
          ? [200, { access_token: "long", expires_in: 5_184_000 }]
          : [200, { access_token: "short", expires_in: 3600 }],
    });
    const token = await client(f).exchangeCode("the-code", "https://web.test/api/v1/facebook/callback");
    expect(token.token).toBe("long");
    expect(token.expiresAt).toBeInstanceOf(Date);
    expect(calls[0]!.searchParams.get("code")).toBe("the-code");
    expect(calls[0]!.searchParams.get("redirect_uri")).toBe("https://web.test/api/v1/facebook/callback");
    expect(calls[1]!.searchParams.get("fb_exchange_token")).toBe("short");
  });

  it("keeps the first token when it can't be exchanged", async () => {
    const { f } = fakeFetch({
      "oauth/access_token": (u) =>
        u.searchParams.get("grant_type") ? [400, { error: { message: "nope", code: 100 } }] : [200, { access_token: "only" }],
    });
    expect((await client(f).exchangeCode("c", "r")).token).toBe("only");
  });

  it("maps ad accounts, payment and status", async () => {
    const { f } = fakeFetch({
      "me/adaccounts": () => [
        200,
        {
          data: [
            {
              id: "act_1",
              name: "Thrive",
              currency: "USD",
              account_status: 1,
              amount_spent: "12345",
              funding_source: "fs1",
              funding_source_details: { display_string: "Visa ending 4242" },
            },
            { id: "act_2", currency: "EUR", account_status: 2, amount_spent: "0" },
          ],
        },
      ],
    });
    const accounts = await client(f).adAccounts("tok");
    expect(accounts[0]).toEqual({
      id: "act_1",
      name: "Thrive",
      currency: "USD",
      accountStatus: 1,
      hasPaymentMethod: true,
      paymentLabel: "Visa ending 4242",
      amountSpentCents: 12345,
      canAdvertise: true,
    });
    expect(accounts[1]).toMatchObject({ name: "Ad account 2", hasPaymentMethod: false, accountStatus: 2 });
  });

  it("finds the last day with spend", async () => {
    const { f } = fakeFetch({
      "act_1/insights": () => [
        200,
        {
          data: [
            { spend: "4.20", date_stop: "2026-12-10" },
            { spend: "3.00", date_stop: "2026-12-13" },
            { spend: "0", date_stop: "2026-12-14" },
          ],
        },
      ],
    });
    expect((await client(f).lastSpendAt("tok", "act_1"))?.toISOString()).toBe("2026-12-13T00:00:00.000Z");
  });

  it("marks an expired token so the person is asked to reconnect", async () => {
    const { f } = fakeFetch({ "me/accounts": () => [400, { error: { message: "Session has expired", code: 190 } }] });
    const err = await client(f).pages("tok").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaError);
    expect((err as MetaError).expired).toBe(true);
  });

  it("splits granted and declined permissions", async () => {
    const { f } = fakeFetch({
      me: () => [200, { id: "42" }],
      "me/permissions": () => [
        200,
        { data: [{ permission: "ads_management", status: "granted" }, { permission: "pages_show_list", status: "declined" }] },
      ],
    });
    expect(await client(f).me("tok")).toEqual({ id: "42", name: null, granted: ["ads_management"], declined: ["pages_show_list"] });
  });
});
