import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attribution, normalizeDomain, originAllowed, parseUserAgent, SESSION_RECORDING_CAP_BYTES } from "../src/lib/sites.js";
import { cookieFrom, TEAM_EMAIL, testApp, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let roll = 0;

beforeEach(async () => {
  roll = 0;
  t = await testApp({ random: () => roll });
});
afterEach(async () => {
  await t.app.close();
});

async function teamCookie(): Promise<string> {
  await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
  const res = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  return cookieFrom(res.headers["set-cookie"]);
}

async function makeStore(cookie: string, payload: Record<string, unknown> = { name: "Taco Loco site", allowed_domains: ["https://www.tacoloco.com/"] }) {
  const res = await t.app.inject({ method: "POST", url: "/v1/team/data-stores", headers: { cookie }, payload });
  expect(res.statusCode).toBe(201);
  return res.json().data_store as { id: string; key: string; allowed_domains: string[] };
}

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]";

function batch(over: Record<string, unknown> = {}) {
  return {
    v: 1,
    session: {
      id: "sess_abcdefgh1",
      visitor_id: "vis_abcdefgh1",
      started_at: Date.parse("2026-12-16T11:59:00Z"),
      entry_url: "https://tacoloco.com/?utm_source=facebook&utm_campaign=lunch&fbclid=IwAR123#menu",
      referrer: "https://m.facebook.com/",
      language: "en-US",
      timezone: "America/Chicago",
      viewport: [390, 844],
    },
    events: [
      { type: "page_view", at: Date.parse("2026-12-16T11:59:00Z"), path: "/", name: "Taco Loco" },
      { type: "click", at: Date.parse("2026-12-16T11:59:05Z"), path: "/", target: "a#order", text: "Order online", x: 120, y: 600 },
      { type: "scroll", at: Date.parse("2026-12-16T11:59:06Z"), path: "/", value: 75 },
      { type: "custom", at: Date.parse("2026-12-16T11:59:07Z"), path: "/", name: "order_click", conversion: true, props: { item: "tacos" } },
    ],
    recording: { seq: 0, events: [{ type: 4, timestamp: 1, data: { href: "https://tacoloco.com/" } }, { type: 2, timestamp: 2, data: {} }] },
    ...over,
  };
}

function send(key: string, body: unknown, origin = "https://www.tacoloco.com", ua = IPHONE) {
  return t.app.inject({
    method: "POST",
    url: `/v1/collect/${key}`,
    headers: { origin, "content-type": "text/plain", "user-agent": ua, "cf-ipcountry": "us" },
    payload: JSON.stringify(body),
  });
}

describe("helpers", () => {
  it("normalizes domains", () => {
    expect(normalizeDomain("https://www.TacoLoco.com/menu")).toBe("tacoloco.com");
    expect(normalizeDomain("order.tacoloco.com")).toBe("order.tacoloco.com");
    expect(normalizeDomain("localhost:3000")).toBe("localhost");
    expect(normalizeDomain("not a domain")).toBeNull();
  });
  it("lets a domain and its subdomains send, nothing else", () => {
    expect(originAllowed("https://tacoloco.com", ["tacoloco.com"])).toBe(true);
    expect(originAllowed("https://shop.tacoloco.com", ["tacoloco.com"])).toBe(true);
    expect(originAllowed("https://eviltacoloco.com", ["tacoloco.com"])).toBe(false);
    expect(originAllowed(undefined, ["tacoloco.com"])).toBe(false);
    expect(originAllowed(undefined, [])).toBe(true);
  });
  it("reads UTM tags, ad clicks and the device", () => {
    expect(attribution("https://a.com/?utm_source=ig&gclid=G1")).toMatchObject({ utmSource: "ig", adClickSource: "google", adClickId: "G1" });
    expect(parseUserAgent(IPHONE)).toEqual({ device: "mobile", browser: "Facebook app", os: "iOS" });
  });
});

describe("team data stores", () => {
  it("creates a store with a public key and lists it", async () => {
    const cookie = await teamCookie();
    const s = await makeStore(cookie);
    expect(s.key).toMatch(/^ds_[0-9a-z]{16}$/);
    expect(s.allowed_domains).toEqual(["tacoloco.com"]);
    const list = await t.app.inject({ method: "GET", url: "/v1/team/data-stores", headers: { cookie } });
    expect(list.json().data_stores).toHaveLength(1);
    expect(list.json().data_stores[0]).toMatchObject({ name: "Taco Loco site", status: "active", sessions_7d: 0, created_by: TEAM_EMAIL });
  });

  it("links a store to a company", async () => {
    const cookie = await teamCookie();
    const b = await t.biz.store.saveBusiness("u-owner", { name: "Taco Loco", presence: "tacoloco.com", phone: null });
    const s = await makeStore(cookie, { name: "Main site", business_id: b.id });
    expect(s).toMatchObject({ business: { id: b.id, name: "Taco Loco" } });
    const bad = await t.app.inject({ method: "POST", url: "/v1/team/data-stores", headers: { cookie }, payload: { name: "x", business_id: "nope" } });
    expect(bad.json().error).toMatchObject({ code: "unknown_business", field: "business_id" });
  });

  it("says which domain is wrong", async () => {
    const cookie = await teamCookie();
    const res = await t.app.inject({ method: "POST", url: "/v1/team/data-stores", headers: { cookie }, payload: { name: "x", allowed_domains: ["taco loco"] } });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.message).toContain("taco loco");
  });

  it("needs a team session", async () => {
    const res = await t.app.inject({ method: "POST", url: "/v1/team/data-stores", payload: { name: "x" } });
    expect(res.statusCode).toBe(401);
  });
});

describe("collect", () => {
  it("saves the visit, its events and the recording", async () => {
    const cookie = await teamCookie();
    const s = await makeStore(cookie);
    const res = await send(s.key, batch());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ record: true });
    expect(res.headers["access-control-allow-origin"]).toBe("https://www.tacoloco.com");

    // A second batch for the same visit adds to it; a retried chunk is kept once.
    await send(s.key, batch({ events: [{ type: "scroll", at: Date.parse("2026-12-16T11:59:30Z"), path: "/", value: 90 }] }));

    const detail = await t.app.inject({ method: "GET", url: `/v1/team/data-stores/${s.id}`, headers: { cookie } });
    const [visit] = detail.json().sessions;
    expect(detail.json().sessions).toHaveLength(1);
    expect(visit).toMatchObject({
      entry_url: "https://tacoloco.com/?utm_source=facebook&utm_campaign=lunch&fbclid=IwAR123",
      utm: { source: "facebook", campaign: "lunch" },
      ad_click: { source: "meta", id: "IwAR123" },
      device: "mobile",
      browser: "Facebook app",
      country: "US",
      viewport: [390, 844],
      page_views: 1,
      clicks: 1,
      conversions: 1,
      max_scroll_pct: 90,
      recorded: true,
    });

    const one = await t.app.inject({ method: "GET", url: `/v1/team/data-stores/${s.id}/sessions/${visit.id}`, headers: { cookie } });
    expect(one.json().events.map((e: { type: string }) => e.type)).toEqual(["page_view", "click", "scroll", "custom", "scroll"]);
    const rec = await t.app.inject({ method: "GET", url: `/v1/team/data-stores/${s.id}/sessions/${visit.id}/recording`, headers: { cookie } });
    expect(rec.json().events).toHaveLength(2);
  });

  it("refuses sites that aren't on the list, and paused stores", async () => {
    const cookie = await teamCookie();
    const s = await makeStore(cookie);
    expect((await send(s.key, batch(), "https://copycat.com")).json().error.code).toBe("origin_not_allowed");
    await t.app.inject({ method: "PATCH", url: `/v1/team/data-stores/${s.id}`, headers: { cookie }, payload: { status: "paused" } });
    const paused = await send(s.key, batch());
    expect(paused.statusCode).toBe(403);
    expect(paused.json().error.code).toBe("store_paused");
    expect(t.sites.sessions).toHaveLength(0);
  });

  it("keeps events but no recording for visits the sample rate leaves out", async () => {
    const cookie = await teamCookie();
    const s = await makeStore(cookie, { name: "Half", sample_rate: 50 });
    roll = 0.9;
    const res = await send(s.key, batch(), "https://anything.com");
    expect(res.json()).toEqual({ record: false });
    expect(t.sites.sessions[0]).toMatchObject({ recorded: false, pageViews: 1 });
    expect(t.sites.chunks.size).toBe(0);
  });

  it("stops recording past the per-visit cap", async () => {
    const cookie = await teamCookie();
    const s = await makeStore(cookie, { name: "Big" });
    await send(s.key, batch(), "https://anything.com");
    t.sites.sessions[0]!.recordingBytes = SESSION_RECORDING_CAP_BYTES;
    const res = await send(s.key, batch({ recording: { seq: 1, events: [{ type: 3, timestamp: 5 }] } }), "https://anything.com");
    expect(res.json()).toEqual({ record: false });
  });

  it("answers the preflight and rejects bad batches", async () => {
    const cookie = await teamCookie();
    const s = await makeStore(cookie);
    const pre = await t.app.inject({ method: "OPTIONS", url: `/v1/collect/${s.key}`, headers: { origin: "https://tacoloco.com" } });
    expect(pre.statusCode).toBe(204);
    expect(pre.headers["access-control-allow-methods"]).toContain("POST");
    expect((await send(s.key, { v: 1 })).statusCode).toBe(422);
    expect((await send("ds_0000000000000000", batch())).statusCode).toBe(404);
  });
});
