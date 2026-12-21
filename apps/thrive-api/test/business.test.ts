import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LOOKUPS_PER_DAY } from "../src/routes/business.js";
import { cookieFrom, testApp, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let cookie: string;
let userId: string;

async function signIn(step: "business" | "pick_assets" = "business") {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
  cookie = cookieFrom(res.headers["set-cookie"]);
  userId = [...t.mem.users.keys()][0]!;
  t.mem.setStep(userId, step);
}

beforeEach(async () => {
  t = await testApp();
  await signIn();
});
afterEach(async () => {
  await t.app.close();
});

const req = (method: "GET" | "POST" | "PUT", url: string, payload?: object, withCookie = true) =>
  t.app.inject({ method, url, payload, headers: withCookie ? { cookie } : {} });

const SITE = `<html><body><h1>Thrive Kitchen</h1><a href="/menu">Menu</a> <a class="btn">Order online</a>
  <a href="https://www.doordash.com/store/thrive-kitchen-123">DoorDash</a>
  <a href="tel:+1 (973) 555-0142">Call us</a>
  <a href="https://wa.me/19735550142">WhatsApp</a>
  <a href="https://instagram.com/thrivekitchen">Instagram</a></body></html>`;

async function lookUp(name = "Thrive Kitchen", presence = "thrivekitchen.com") {
  const res = await req("POST", "/v1/business", { name, presence });
  expect(res.statusCode).toBe(202);
  await t.idle();
  return { id: res.json().lookup_id as string, poll: async () => (await req("GET", `/v1/business/lookups/${res.json().lookup_id}`)).json() };
}

describe("POST /v1/business", () => {
  it("reads the website, searches, checks the links and lists the places", async () => {
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    t.web.pages["https://www.ubereats.com/store/thrive-kitchen/abc"] = { html: "<title>Thrive Kitchen - Uber Eats</title>" };
    t.web.pages["https://www.grubhub.com/restaurant/thrive-cafe/9"] = { html: "<title>Thrive Cafe in Boston</title>" };
    t.web.pages["https://www.etsy.com/shop/gone"] = { status: 404 };
    t.search.places = [
      { kind: "delivery_app", name: "Uber Eats", label: "Delivery", url: "https://www.ubereats.com/store/thrive-kitchen/abc", confidence: "high", origin: "search" },
      { kind: "delivery_app", name: "Grubhub", label: "Delivery", url: "https://www.grubhub.com/restaurant/thrive-cafe/9", confidence: "medium", origin: "search" },
      { kind: "marketplace", name: "Etsy", label: "Shop", url: "https://www.etsy.com/shop/gone", confidence: "high", origin: "search" },
      { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://www.doordash.com/store/thrive-kitchen-123", confidence: "medium", origin: "search" },
    ];

    const { poll } = await lookUp();
    const body = await poll();

    expect(body.status).toBe("done");
    expect(body.checks.map((c: { key: string; state: string }) => `${c.key}:${c.state}`)).toEqual([
      "website:done",
      "delivery:done",
      "marketplaces:done",
      "messaging:done",
    ]);
    const rows = body.places.map((p: { name: string; detail: string; label: string; checked: boolean; confidence: string }) =>
      [p.name, p.detail, p.label, p.checked, p.confidence].join(" | "),
    );
    expect(rows).toEqual([
      "Your website | thrivekitchen.com | Online orders | true | high",
      "DoorDash | doordash.com/store/thrive-kitchen-123 | Delivery | true | high",
      "Phone | (973) 555-0142 | Calls | true | high",
      "WhatsApp | (973) 555-0142 | Messages | true | high",
      "Instagram | instagram.com/thrivekitchen | Messages | true | high",
      "Uber Eats | ubereats.com/store/thrive-kitchen/abc | Delivery | true | high",
      // Page loads but names another business: shown as "Not sure", unticked.
      "Grubhub | grubhub.com/restaurant/thrive-cafe/9 | Delivery | false | low",
    ]);
    // Etsy link was dead, so it was dropped.
    expect(t.search.inputs[0]).toMatchObject({
      name: "Thrive Kitchen",
      website: "https://thrivekitchen.com/",
    });
    const lookup = [...t.biz.lookups.values()][0]!;
    // Two rounds: the first finds every presence, the second follows the phone numbers found on their site.
    expect(t.search.inputs[1]!.follow).toEqual([
      "phone +19735550142 (find listings and WhatsApp with this number)",
    ]);
    // Two search rounds, then the facts read of their own pages (the fake reader costs 50,000).
    expect(lookup.costMicros).toBe(20_000 * 4 + 2_000 * 20 + 4 * 10_000 + (20_000 * 4 + 2_000 * 20 + 2 * 10_000) + 50_000);
    expect(lookup.crawl).toMatchObject({ stopped_by: null, steps: expect.arrayContaining([
      { clue: "url:https://thrivekitchen.com/", from: null, did: "read", found: expect.arrayContaining(["Your website", "DoorDash"]) },
    ]) });
  });

  it("reads the website's order and contact pages and its link-in-bio page", async () => {
    t.web.pages["https://thrivekitchen.com/"] = {
      html: `<h1>Thrive Kitchen</h1><a href="/order-online">Order</a><a href="/about">About</a>
        <a href="https://linktr.ee/thrivekitchen">All our links</a>`,
    };
    t.web.pages["https://thrivekitchen.com/order-online"] = { html: `<a href="https://order.toasttab.com/online/thrive-kitchen">Pickup</a>` };
    t.web.pages["https://linktr.ee/thrivekitchen"] = {
      html: `<a href="https://www.etsy.com/shop/thrivekitchen">Etsy</a><a href="https://www.instagram.com/thrivekitchen">IG</a>`,
    };
    const { poll } = await lookUp();
    const body = await poll();
    expect(body.places.map((p: { name: string; confidence: string }) => `${p.name}:${p.confidence}`)).toEqual([
      "Your website:high",
      "Toast:high",
      "Etsy:high",
      "Instagram:high",
    ]);
    expect(t.web.requested).not.toContain("https://thrivekitchen.com/about");
  });

  it("saves a typed Instagram link as a place without loading it, and reads the pages search found", async () => {
    t.web.pages["https://linktr.ee/anacakes"] = {
      html: `<title>Ana Cakes | Linktree</title><a href="https://wa.me/5511987654321">Order on WhatsApp</a>
        <a href="https://www.instagram.com/anacakes">Instagram</a>`,
    };
    // A page search found that names someone else: its links aren't taken.
    t.web.pages["https://anacakes-bakery.com/"] = { html: `<h1>Other Bakery</h1><a href="https://www.doordash.com/store/other-1">DoorDash</a>` };
    t.search.pages = ["https://linktr.ee/anacakes", "https://anacakes-bakery.com/"];
    t.search.places = [
      { kind: "social_profile", name: "Instagram", label: "Messages", url: "https://instagram.com/anacakes/", confidence: "medium", origin: "search" },
      { kind: "social_profile", name: "Facebook", label: "Messages", url: "https://www.facebook.com/anacakesbr", confidence: "medium", origin: "search" },
      { kind: "other", name: "Linktree", label: "Links", url: "https://linktr.ee/anacakes", confidence: "high", origin: "search" },
    ];
    const { poll } = await lookUp("Ana Cakes", "https://www.instagram.com/anacakes");
    const body = await poll();
    expect(body.status).toBe("done");
    expect(body.checks.map((c: { key: string }) => c.key)).toEqual(["delivery", "marketplaces", "messaging"]);
    expect(body.places.map((p: { kind: string; name: string; detail: string; label: string; confidence: string; checked: boolean }) =>
      [p.kind, p.name, p.detail, p.label, p.confidence, p.checked].join(" | "),
    )).toEqual([
      "social_profile | Instagram | instagram.com/anacakes | Messages | high | true",
      "social_profile | Facebook | facebook.com/anacakesbr | Messages | medium | true",
      // On a link-in-bio page search found: it matches them (it links their Instagram), but isn't known to be theirs.
      "whatsapp | WhatsApp | +55 11 98765 4321 | Messages | medium | true",
    ]);
    expect(t.search.inputs[0]).toMatchObject({
      presence: "Instagram profile https://www.instagram.com/anacakes (@anacakes)",
      known: [expect.objectContaining({ kind: "social_profile", url: "https://www.instagram.com/anacakes" })],
    });
    expect(t.web.requested.some((u) => /instagram|facebook/.test(u))).toBe(false);
  });

  it("trusts the profile search finds for a typed @handle", async () => {
    t.search.places = [
      { kind: "social_profile", name: "Instagram", label: "Messages", url: "https://www.instagram.com/AnaCakes", confidence: "medium", origin: "search" },
      { kind: "social_profile", name: "TikTok", label: "Messages", url: "https://www.tiktok.com/@ana.cakes.sp", confidence: "low", origin: "search" },
    ];
    const { poll } = await lookUp("Ana Cakes", "@anacakes");
    const body = await poll();
    expect(body.places.map((p: { name: string; confidence: string; checked: boolean }) => `${p.name}:${p.confidence}:${p.checked}`)).toEqual([
      "Instagram:high:true",
      "TikTok:low:false",
    ]);
  });

  it("uses a phone number as a place and searches with it", async () => {
    t.search.places = [];
    const { poll } = await lookUp("Ana Cakes", "(973) 555-0199");
    const body = await poll();
    expect(body.status).toBe("done");
    expect(body.checks.map((c: { key: string }) => c.key)).toEqual(["delivery", "marketplaces", "messaging"]);
    expect(body.places).toEqual([expect.objectContaining({ kind: "phone", phone: "+19735550199", detail: "(973) 555-0199", checked: true })]);
    expect(t.search.inputs[0]!.presence).toBe("phone +19735550199");
  });

  it("ends empty when nothing is found", async () => {
    const { poll } = await lookUp("Ghost Bakery", "@ghostbakery");
    expect(await poll()).toMatchObject({ status: "empty", attempt: 1, places: [] });
    expect(t.search.inputs[0]!.presence).toBe("@ghostbakery (a handle; find which network it is on)");
  });

  it("keeps what the website gave when the search fails", async () => {
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    t.search.error = new Error("overloaded");
    const { poll } = await lookUp();
    // A failed search is a failed lookup, even with website places: the screen offers to try again.
    expect((await poll()).status).toBe("failed");
  });

  it("reads only the website when the Anthropic key isn't set", async () => {
    await t.app.close();
    t = await testApp({ searcher: null });
    await signIn();
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    const { poll } = await lookUp();
    const body = await poll();
    expect(body.status).toBe("done");
    expect(body.places).toHaveLength(5);
  });

  it("shows running, with progress and no places, while the lookup is going", async () => {
    let release!: () => void;
    t.search.hold = new Promise((r) => (release = r));
    t.search.searches = 3;
    const res = await req("POST", "/v1/business", { name: "Thrive", presence: "thrive.com" });
    await new Promise((r) => setTimeout(r, 10));
    const body = (await req("GET", `/v1/business/lookups/${res.json().lookup_id}`)).json();
    expect(body.status).toBe("running");
    expect(body.places).toEqual([]);
    expect(body.checks.map((c: { state: string }) => c.state)).toEqual(["done", "done", "running", "pending"]);
    const again = await req("POST", "/v1/business", { name: "Thrive", presence: "thrive.com" });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("lookup_running");
    release();
    await t.idle();
  });

  it("starts over when the name or presence changes", async () => {
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    await lookUp();
    t.search.places = [];
    const { poll } = await lookUp("Other Place", "@other");
    expect((await poll()).places).toEqual([]);
  });

  it("checks the input", async () => {
    const res = await req("POST", "/v1/business", { name: " ", presence: "thrive.com" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: "validation_failed", field: "name" });
  });

  it("needs a login and the business step", async () => {
    expect((await req("POST", "/v1/business", { name: "A", presence: "a.com" }, false)).statusCode).toBe(401);
    t.mem.setStep(userId, "pick_assets");
    const res = await req("POST", "/v1/business", { name: "A", presence: "a.com" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("wrong_step");
  });

  it(`allows ${LOOKUPS_PER_DAY} lookups a day`, async () => {
    for (let i = 0; i < LOOKUPS_PER_DAY; i++) await lookUp();
    const res = await req("POST", "/v1/business", { name: "Thrive Kitchen", presence: "thrivekitchen.com" });
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("too_many_lookups");
    t.advance(25 * 60 * 60 * 1000);
    expect((await req("POST", "/v1/business", { name: "Thrive Kitchen", presence: "thrivekitchen.com" })).statusCode).toBe(202);
    await t.idle();
  });
});

describe("GET /v1/business", () => {
  it("returns what was typed and the latest lookup, to resume", async () => {
    expect((await req("GET", "/v1/business")).json()).toEqual({ business: null, lookup_id: null, identify: null });
    const { id } = await lookUp("Ana Cakes", "anacakes.com");
    expect((await req("GET", "/v1/business")).json()).toEqual({
      business: {
        name: "Ana Cakes",
        presence: "anacakes.com",
        description: null,
        city: null,
        category: null,
        website: null,
        logo_url: null,
        link: null,
        identified: false,
      },
      lookup_id: id,
      identify: null,
    });
  });
});

describe("GET /v1/business/lookups/:id", () => {
  it("hides other people's lookups", async () => {
    const { id } = await lookUp();
    t.biz.lookups.get(id)!.userId = "someone-else";
    expect((await req("GET", `/v1/business/lookups/${id}`)).statusCode).toBe(404);
  });
});

describe("POST /v1/business/lookups/:id/hint", () => {
  it("searches again with the owner's words and keeps what was found", async () => {
    t.search.places = [];
    const first = await lookUp("Ana Cakes", "(973) 555-0199");
    t.web.pages["https://www.etsy.com/shop/anacakes"] = { html: "Ana Cakes custom cakes" };
    t.search.places = [
      { kind: "marketplace", name: "Etsy", label: "Shop", url: "https://www.etsy.com/shop/anacakes", confidence: "high", origin: "search" },
    ];
    const res = await req("POST", `/v1/business/lookups/${first.id}/hint`, { text: "We also sell on Etsy" });
    expect(res.statusCode).toBe(202);
    await t.idle();
    const body = (await req("GET", `/v1/business/lookups/${res.json().lookup_id}`)).json();
    expect(body.attempt).toBe(2);
    expect(body.places.map((p: { name: string }) => p.name)).toEqual(["Phone", "Etsy"]);
    expect(t.search.inputs[1]).toMatchObject({ hint: "We also sell on Etsy" });
    expect(t.search.inputs[1]!.known.map((k) => k.name)).toEqual(["Phone"]);
  });

  it("reports a second empty search as attempt 2", async () => {
    const first = await lookUp("Ghost", "@ghost");
    const res = await req("POST", `/v1/business/lookups/${first.id}/hint`, { text: "Farmers market on Saturdays" });
    await t.idle();
    expect((await req("GET", `/v1/business/lookups/${res.json().lookup_id}`)).json()).toMatchObject({ status: "empty", attempt: 2 });
  });

  it("refuses an empty or long hint", async () => {
    const first = await lookUp();
    expect((await req("POST", `/v1/business/lookups/${first.id}/hint`, { text: "" })).statusCode).toBe(422);
    expect((await req("POST", `/v1/business/lookups/${first.id}/hint`, { text: "x".repeat(501) })).statusCode).toBe(422);
  });
});

describe("POST /v1/business/places", () => {
  beforeEach(async () => {
    t.search.places = [];
    await lookUp("Ana Cakes", "@anacakes");
  });

  it("adds a link that loads", async () => {
    t.web.pages["https://anacakes.com/"] = { html: "<button>Add to cart</button>" };
    const res = await req("POST", "/v1/business/places", { value: "anacakes.com" });
    expect(res.statusCode).toBe(201);
    expect(res.json().place).toMatchObject({ kind: "website", name: "anacakes.com", label: "Online orders", checked: true, source: "user" });
  });

  it("names known platforms, even when they turn bots away", async () => {
    t.web.pages["https://www.doordash.com/store/ana-cakes-1"] = { status: 403 };
    const res = await req("POST", "/v1/business/places", { value: "https://www.doordash.com/store/ana-cakes-1" });
    expect(res.json().place).toMatchObject({ kind: "delivery_app", name: "DoorDash", label: "Delivery" });
  });

  it("adds a social profile link or an @handle without loading it", async () => {
    expect((await req("POST", "/v1/business/places", { value: "instagram.com/ana.cakes" })).json().place).toMatchObject({
      kind: "social_profile",
      name: "Instagram",
      label: "Messages",
      url: "https://www.instagram.com/ana.cakes",
    });
    expect((await req("POST", "/v1/business/places", { value: "@anacakes_sp" })).json().place).toMatchObject({
      kind: "social_profile",
      name: "Instagram",
      detail: "instagram.com/anacakes_sp",
    });
    expect((await req("POST", "/v1/business/places", { value: "https://www.facebook.com/anacakesbr/" })).json().place).toMatchObject({
      name: "Facebook",
      url: "https://www.facebook.com/anacakesbr",
    });
    expect(t.web.requested.some((u) => /instagram|facebook/.test(u))).toBe(false);
  });

  it("adds phone and WhatsApp numbers", async () => {
    expect((await req("POST", "/v1/business/places", { value: "+1 973 555 0123" })).json().place).toMatchObject({
      kind: "phone",
      phone: "+19735550123",
    });
    expect((await req("POST", "/v1/business/places", { value: "wa.me/5511987654321" })).json().place).toMatchObject({
      kind: "whatsapp",
      phone: "+5511987654321",
    });
  });

  it("returns 422 not_reachable for a dead link or a bad number", async () => {
    for (const value of ["deadsite.com", "12345", "hello there"]) {
      const res = await req("POST", "/v1/business/places", { value });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe("not_reachable");
    }
  });

  it("re-ticks a place that is already there instead of adding it twice", async () => {
    const a = (await req("POST", "/v1/business/places", { value: "(973) 555-0123" })).json().place;
    await req("PUT", "/v1/business/places", { places: [{ id: a.id, checked: false }] }).catch(() => undefined);
    const b = (await req("POST", "/v1/business/places", { value: "+19735550123" })).json().place;
    expect(b.id).toBe(a.id);
    expect(b.checked).toBe(true);
  });
});

describe("PUT /v1/business/places", () => {
  it("saves the ticks and moves on to Connect Facebook", async () => {
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    const { poll } = await lookUp();
    const places = (await poll()).places as { id: string }[];
    const res = await req("PUT", "/v1/business/places", {
      places: places.map((p, i) => ({ id: p.id, checked: i === 0 })),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ step: "connect_facebook" });
    expect(await t.mem.store.getStep(userId)).toBe("connect_facebook");
    const saved = t.biz.places.get(t.biz.businesses.get(userId)!.id)!;
    expect(saved.filter((p) => p.confirmed).map((p) => p.name)).toEqual(["Your website"]);
  });

  it("needs at least one ticked place", async () => {
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    const { poll } = await lookUp();
    const places = (await poll()).places as { id: string }[];
    const res = await req("PUT", "/v1/business/places", { places: places.map((p) => ({ id: p.id, checked: false })) });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("none_checked");
    expect(await t.mem.store.getStep(userId)).toBe("business");
  });
});

describe("POST /v1/support/requests", () => {
  it("records a request to be contacted at the sign-in email", async () => {
    const res = await req("POST", "/v1/support/requests", { reason: "no_online_presence" });
    expect(res.statusCode).toBe(201);
    expect(res.json().email).toBe("owner@business.com");
    expect(t.biz.support).toEqual([
      expect.objectContaining({ userId, reason: "no_online_presence", channel: "email", contact: "owner@business.com", step: "business" }),
    ]);
  });

  it("only takes known reasons", async () => {
    expect((await req("POST", "/v1/support/requests", { reason: "other" })).statusCode).toBe(422);
  });
});

describe("POST /v1/setup/back", () => {
  it("goes from Pick back to Connect Facebook", async () => {
    t.mem.setStep(userId, "pick_assets");
    expect((await req("POST", "/v1/setup/back")).json()).toEqual({ step: "connect_facebook" });
  });

  it("goes from Connect Facebook back to Your business, and not further", async () => {
    t.mem.setStep(userId, "connect_facebook");
    expect((await req("POST", "/v1/setup/back")).json()).toEqual({ step: "business" });
    const res = await req("POST", "/v1/setup/back");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("wrong_step");
  });
});
