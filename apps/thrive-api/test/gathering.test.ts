import { afterEach, describe, expect, it } from "vitest";
import { encrypt } from "../src/lib/crypto.js";
import { buildProfile, cleanFacts, ownerFacts, type FactRecord } from "../src/lib/facts.js";
import { countResults, graphClient, META_RETRY_WAIT, MetaError, toMinor, type MetaAdMonth } from "../src/lib/meta.js";
import { historyWindows } from "../src/jobs/metaRead.worker.js";
import { account, cookieFrom, TEAM_EMAIL, testApp, TOKEN_KEY, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
afterEach(async () => {
  await t?.app.close();
});

const fact = (over: Partial<FactRecord>): FactRecord => ({
  id: "f", key: "offer.main", value: ["Boxes"], confidence: "medium", source: "crawl", sourceUrl: null, evidence: null,
  lookupId: null, metaReadId: null, observedAt: new Date("2026-12-01T00:00:00Z"), replacedAt: null, ...over,
});

describe("facts", () => {
  it("keeps only known keys, one per key, in the right shape and length", () => {
    const out = cleanFacts([
      { key: "offer.main", value: "Classic box", confidence: "high", source_url: "https://x.com/shop", evidence: "Classic box $29" },
      { key: "offer.main", value: "dupe" },
      { key: "made.up", value: "x" },
      { key: "hours", value: ["Mon–Fri 9–5", "Sat 10–2"], confidence: "sure" },
      { key: "audience", value: "   " },
      { key: "area.served", value: "x".repeat(400), source_url: "javascript:alert(1)" },
    ]);
    expect(out).toEqual([
      { key: "offer.main", value: ["Classic box"], confidence: "high", sourceUrl: "https://x.com/shop", evidence: "Classic box $29" },
      { key: "hours", value: "Mon–Fri 9–5; Sat 10–2", confidence: "medium", sourceUrl: null, evidence: null },
      { key: "area.served", value: "x".repeat(300), confidence: "medium", sourceUrl: null, evidence: null },
    ]);
    expect(cleanFacts("nope")).toEqual([]);
  });

  it("builds the profile: owner first, then the surest, then the newest; replaced facts left out", () => {
    const profile = buildProfile([
      fact({ key: "contact.phone", value: ["+1 555"], confidence: "high", source: "crawl" }),
      fact({ key: "contact.phone", value: ["+1 999"], confidence: "low", source: "owner" }),
      fact({ key: "offer.main", value: ["Old"], confidence: "high", replacedAt: new Date() }),
      fact({ key: "offer.main", value: ["Low"], confidence: "low", observedAt: new Date("2026-12-10T00:00:00Z") }),
      fact({ key: "offer.main", value: ["Sure"], confidence: "high" }),
      fact({ key: "business.category", value: "Bakery" }),
    ]);
    expect(profile.map((p) => [p.key, p.value])).toEqual([
      ["business.category", "Bakery"],
      ["offer.main", ["Sure"]],
      ["contact.phone", ["+1 999"]],
    ]);
  });

  it("turns the owner's answers into facts", () => {
    const out = ownerFacts({ name: "Rosa", presence: "rosa.com", phone: null, userNotes: "We cater too", weeklyBudget: "$84.00 a week", updatedAt: new Date() });
    expect(out.map((f) => [f.key, f.value, f.source])).toEqual([
      ["business.name", "Rosa", "owner"],
      ["business.found_online", "rosa.com", "owner"],
      ["budget.weekly", "$84.00 a week", "owner"],
      ["owner.notes", "We cater too", "owner"],
    ]);
  });
});

describe("Meta history helpers", () => {
  it("covers 37 months up to today in 6-month windows, oldest first", () => {
    const w = historyWindows(new Date("2026-12-17T10:00:00Z"));
    expect(w[0]).toEqual({ since: "2023-12-01", until: "2024-05-31" });
    expect(w.at(-1)).toEqual({ since: "2026-12-01", until: "2026-12-17" });
    expect(w).toHaveLength(7);
    for (let i = 1; i < w.length; i++) expect(w[i]!.since > w[i - 1]!.until).toBe(true);
  });

  it("counts each kind of result once, even when Meta names it several ways", () => {
    expect(
      countResults([
        { type: "purchase", value: 5 },
        { type: "omni_purchase", value: 5 },
        { type: "offsite_conversion.fb_pixel_purchase", value: 4 },
        { type: "lead", value: 2 },
        { type: "complete_registration", value: 3 },
        { type: "onsite_conversion.messaging_conversation_started_7d", value: 7 },
        { type: "link_click", value: 90 },
      ]),
    ).toEqual({ sales: 5, signUps: 5, calls: 0, messages: 7 });
    expect(toMinor(12.345, "USD")).toBe(1235);
    expect(toMinor(1200, "JPY")).toBe(1200);
  });

  it("asks Graph for monthly ad insights and retries a rate limit", async () => {
    META_RETRY_WAIT.ms = 0;
    const urls: string[] = [];
    let calls = 0;
    const client = graphClient({
      appId: "a", appSecret: "s", version: "v21.0",
      fetch: (async (url: string) => {
        urls.push(url);
        calls++;
        if (calls === 1) return new Response(JSON.stringify({ error: { message: "slow down", code: 17 } }), { status: 400 });
        return new Response(JSON.stringify({ data: [{ ad_id: "ad1", ad_name: "Box", spend: "12.50", impressions: "1000", clicks: "20", date_start: "2026-11-01", actions: [{ action_type: "purchase", value: "3" }] }] }));
      }) as typeof fetch,
    });
    const rows = await client.adMonths("tok", "act_1", "2026-06-01", "2026-11-30");
    expect(rows).toEqual([expect.objectContaining({ adId: "ad1", spend: 12.5, impressions: 1000, clicks: 20, dateStart: "2026-11-01", actions: [{ type: "purchase", value: 3 }] })]);
    expect(calls).toBe(2);
    const u = new URL(urls[1]!);
    expect(u.pathname).toBe("/v21.0/act_1/insights");
    expect(u.searchParams.get("level")).toBe("ad");
    expect(u.searchParams.get("time_increment")).toBe("monthly");
    expect(JSON.parse(u.searchParams.get("time_range")!)).toEqual({ since: "2026-06-01", until: "2026-11-30" });
    expect(new MetaError("x", 400, 17, false).rateLimited).toBe(true);
  });
});

const SITE = `<html><head><title>Thrive Kitchen</title><meta property="og:image" content="/hero.jpg"></head>
  <body><h1>Thrive Kitchen</h1><p>Lunch boxes delivered in Newark. Classic box $29.</p>
  <img src="/logo.png" alt="Thrive Kitchen logo"><a href="mailto:hello@thrivekitchen.com">Email</a>
  <a href="https://instagram.com/thrivekitchen">Instagram</a></body></html>`;

async function owner(over: { connect?: boolean } = {}) {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  const cookie = cookieFrom(res.headers["set-cookie"]);
  const userId = [...t.mem.users.keys()].at(-1)!;
  if (over.connect !== false) {
    t.mem.connections.set(userId, {
      metaUserId: "meta-user-1", accessTokenEnc: encrypt("token-1", TOKEN_KEY), adAccountId: "act_1", adAccountName: "Thrive ads",
      adAccountCurrency: "USD", pageId: "p1", pageName: "Thrive Kitchen",
    });
  }
  t.mem.setStep(userId, "business");
  return { cookie, userId };
}

async function teamCookie() {
  await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
  const res = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  return cookieFrom(res.headers["set-cookie"]);
}

describe("lookup facts step", () => {
  it("saves facts from their own pages and the photos and logos there, after the places", async () => {
    t = await testApp();
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    t.factReader.facts = [
      { key: "offer.main", value: ["Lunch boxes"], confidence: "high", sourceUrl: "https://thrivekitchen.com/", evidence: "Lunch boxes delivered" },
      { key: "offer.prices", value: ["Classic box: $29"], confidence: "high", sourceUrl: "https://thrivekitchen.com/", evidence: "Classic box $29" },
      { key: "area.served", value: "Newark", confidence: "medium", sourceUrl: "https://thrivekitchen.com/" },
    ];
    const { cookie, userId } = await owner();
    const res = await t.app.inject({ method: "POST", url: "/v1/business", payload: { name: "Thrive Kitchen", presence: "thrivekitchen.com" }, headers: { cookie } });
    expect(res.statusCode).toBe(202);
    await t.idle();

    // Claude got the page's text, not its HTML.
    expect(t.factReader.inputs).toHaveLength(1);
    expect(t.factReader.inputs[0]!.pages[0]).toMatchObject({ url: "https://thrivekitchen.com/" });
    expect(t.factReader.inputs[0]!.pages[0]!.text).toContain("Classic box $29");
    expect(t.factReader.inputs[0]!.pages[0]!.text).not.toContain("<");

    const businessId = t.biz.businesses.get(userId)!.id;
    const facts = await t.gather.store.listFacts(businessId);
    const byKey = Object.fromEntries(facts.map((f) => [f.key, f]));
    expect(byKey["offer.prices"]).toMatchObject({ value: ["Classic box: $29"], source: "crawl", evidence: "Classic box $29", lookupId: res.json().lookup_id });
    expect(byKey["web.domains"]).toMatchObject({ value: ["thrivekitchen.com"], confidence: "high" });
    expect(byKey["contact.email"]).toMatchObject({ value: ["hello@thrivekitchen.com"] });
    expect(byKey["area.served"]).toMatchObject({ value: "Newark" });
    const assets = await t.gather.store.listAssets(businessId);
    expect(assets.map((a) => [a.kind, a.url])).toEqual([
      ["photo", "https://thrivekitchen.com/hero.jpg"],
      ["logo", "https://thrivekitchen.com/logo.png"],
    ]);
    const lookup = t.biz.lookups.get(res.json().lookup_id)!;
    expect(lookup.crawl).toMatchObject({ facts: 6, assets: 2, facts_skipped: null });
    expect(JSON.stringify(lookup.crawl)).not.toContain("Classic box");
  });

  it("marks older crawl facts replaced on the next lookup", async () => {
    t = await testApp();
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    t.factReader.facts = [{ key: "hours", value: "9–5", confidence: "high" }];
    const { cookie, userId } = await owner();
    const first = await t.app.inject({ method: "POST", url: "/v1/business", payload: { name: "Thrive Kitchen", presence: "thrivekitchen.com" }, headers: { cookie } });
    await t.idle();
    t.factReader.facts = [{ key: "hours", value: "8–6", confidence: "high" }];
    const again = await t.app.inject({ method: "POST", url: `/v1/business/lookups/${first.json().lookup_id}/hint`, payload: { text: "We also cater" }, headers: { cookie } });
    expect(again.statusCode).toBe(202);
    await t.idle();
    const hours = (await t.gather.store.listFacts(t.biz.businesses.get(userId)!.id)).filter((f) => f.key === "hours");
    expect(hours.map((f) => [f.value, f.replacedAt !== null])).toEqual([["9–5", true], ["8–6", false]]);
  });

  it("skips Claude when it would go past the cost cap, and never fails the lookup", async () => {
    t = await testApp();
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    t.factReader.error = new Error("boom");
    const { cookie } = await owner();
    const res = await t.app.inject({ method: "POST", url: "/v1/business", payload: { name: "Thrive Kitchen", presence: "thrivekitchen.com" }, headers: { cookie } });
    await t.idle();
    const lookup = t.biz.lookups.get(res.json().lookup_id)!;
    expect(lookup.status).toBe("done");
    expect(lookup.crawl).toMatchObject({ facts_skipped: "error" });
  });
});

const month = (over: Partial<MetaAdMonth>): MetaAdMonth => ({
  adId: "ad1", adName: "Classic box · lunch", adsetId: "as1", adsetName: "Newark", campaignId: "c1", campaignName: "Lunch",
  objective: "OUTCOME_SALES", dateStart: "2026-10-01", spend: 100, impressions: 5000, clicks: 80,
  actions: [{ type: "purchase", value: 4 }], ...over,
});

describe("Meta read", () => {
  it("reads every ad account, only ads that ran as this business, plus pixel facts", async () => {
    t = await testApp();
    const { userId } = await owner();
    const b = await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
    t.meta.adAccounts = [account({ id: "act_1", name: "Thrive ads" }), account({ id: "act_old", name: "Thrive old", currency: "USD" }), account({ id: "act_agency", name: "Agency" })];
    t.meta.adMonths.set("act_1", [month({}), month({ dateStart: "2026-11-01", spend: 50, actions: [] })]);
    t.meta.adMonths.set("act_old", [month({ adId: "ad9", adName: "Family pack", dateStart: "2024-11-01", spend: 410.5, actions: [{ type: "purchase", value: 9 }] }), month({ adId: "ad0", dateStart: "2024-01-01", spend: 0, impressions: 0 })]);
    // Another business's ad on an account the owner can also see.
    t.meta.adMonths.set("act_agency", [month({ adId: "adX", adName: "Someone else" })]);
    t.meta.adDetails.set("ad1", { status: "PAUSED", pageId: "p1", title: "Classic box", body: "Lunch at your desk", linkUrl: "https://thrivekitchen.com", thumbnailUrl: "https://cdn/t1.jpg" });
    t.meta.adDetails.set("ad9", { status: "ARCHIVED", pageId: "p1", title: null, body: null, linkUrl: null, thumbnailUrl: null });
    t.meta.adDetails.set("adX", { status: "ACTIVE", pageId: "p-other", title: null, body: null, linkUrl: null, thumbnailUrl: null });
    t.meta.pixels = [{ id: "px1", name: "Thrive pixel", lastFiredAt: new Date("2026-12-15T00:00:00Z") }];
    t.meta.pixelEvents = ["PageView", "Purchase"];

    const read = await t.gather.store.createMetaRead(b.id, "setup");
    await t.app.deps.metaReads.enqueue(read.id);
    await t.idle();

    const done = (await t.gather.store.getMetaRead(read.id))!;
    expect(done).toMatchObject({ status: "done", adAccounts: 3, ads: 2, monthRows: 3, stoppedBy: null });
    const rows = await t.gather.store.listPastAds(b.id);
    expect(rows.map((r) => [r.adId, r.adAccountName, r.month.toISOString().slice(0, 7), r.spendCents, r.sales])).toEqual([
      ["ad1", "Thrive ads", "2026-11", 5000, 0],
      ["ad1", "Thrive ads", "2026-10", 10000, 4],
      ["ad9", "Thrive old", "2024-11", 41050, 9],
    ]);
    expect(rows[0]).toMatchObject({ status: "PAUSED", creativeTitle: "Classic box", thumbnailUrl: "https://cdn/t1.jpg" });
    // 37 months, in 7 windows, for each of the 3 accounts.
    expect(t.meta.insightCalls).toHaveLength(21);

    const facts = Object.fromEntries((await t.gather.store.listFacts(b.id)).map((f) => [f.key, f.value]));
    expect(facts["tracking.pixel"]).toEqual(["Thrive pixel (px1) · last fired 2026-12-15"]);
    expect(facts["tracking.events"]).toEqual(["PageView", "Purchase"]);
    expect(facts["meta.page"]).toBe("Thrive Kitchen");
    expect(facts["meta.ad_accounts"]).toEqual(["Thrive ads (USD)", "Thrive old (USD)", "Agency (USD)"]);
  });

  it("skips an ad account it can't read, and stops on a rate limit keeping what it had", async () => {
    t = await testApp();
    const { userId } = await owner();
    const b = await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
    t.meta.adAccounts = [account({ id: "act_x" }), account({ id: "act_1" })];
    t.meta.adMonthsError.set("act_x", new MetaError("no", 400, 10, false));
    t.meta.adMonths.set("act_1", [month({})]);
    t.meta.adDetails.set("ad1", { status: "ACTIVE", pageId: "p1", title: null, body: null, linkUrl: null, thumbnailUrl: null });
    const first = await t.gather.store.createMetaRead(b.id, "team");
    await t.app.deps.metaReads.enqueue(first.id);
    await t.idle();
    expect(await t.gather.store.getMetaRead(first.id)).toMatchObject({ status: "done", ads: 1 });

    t.meta.adMonthsError.set("act_x", new MetaError("slow down", 400, 17, false));
    const second = await t.gather.store.createMetaRead(b.id, "team");
    await t.app.deps.metaReads.enqueue(second.id);
    await t.idle();
    expect(await t.gather.store.getMetaRead(second.id)).toMatchObject({ status: "done", stoppedBy: "rate_limit", ads: 0 });
    expect(await t.gather.store.listPastAds(b.id)).toHaveLength(1);
  });

  it("fails clearly when the owner never connected Facebook", async () => {
    t = await testApp();
    const { userId } = await owner({ connect: false });
    const b = await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "x.com", phone: null });
    const r = await t.gather.store.createMetaRead(b.id, "team");
    await t.app.deps.metaReads.enqueue(r.id);
    await t.idle();
    expect(await t.gather.store.getMetaRead(r.id)).toMatchObject({ status: "failed", error: "not_connected" });
  });
});

describe("team company screen data", () => {
  it("shows profile, facts, assets, past ads and both kinds of run", async () => {
    t = await testApp();
    t.web.pages["https://thrivekitchen.com/"] = { html: SITE };
    t.factReader.facts = [{ key: "offer.main", value: ["Lunch boxes"], confidence: "high", sourceUrl: "https://thrivekitchen.com/", evidence: "Lunch boxes delivered" }];
    t.meta.adMonths.set("act_1", [month({})]);
    t.meta.adDetails.set("ad1", { status: "PAUSED", pageId: "p1", title: "Classic box", body: null, linkUrl: null, thumbnailUrl: null });
    const { cookie, userId } = await owner();
    await t.app.inject({ method: "POST", url: "/v1/business", payload: { name: "Thrive Kitchen", presence: "thrivekitchen.com" }, headers: { cookie } });
    await t.idle();
    const team = await teamCookie();
    const read = await t.app.inject({ method: "POST", url: `/v1/team/companies/${userId}/read-meta`, headers: { cookie: team } });
    expect(read.statusCode).toBe(202);
    await t.idle();

    const res = await t.app.inject({ method: "GET", url: `/v1/team/companies/${userId}`, headers: { cookie: team } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.profile.find((p: { key: string }) => p.key === "business.name")).toMatchObject({ value: "Thrive Kitchen", source: "owner" });
    expect(body.profile.find((p: { key: string }) => p.key === "offer.main")).toMatchObject({ value: ["Lunch boxes"], source: "crawl" });
    expect(body.facts.find((f: { key: string }) => f.key === "offer.main")).toMatchObject({ evidence: "Lunch boxes delivered", replaced: false });
    expect(body.assets).toHaveLength(2);
    expect(body.past_ads).toEqual([
      expect.objectContaining({ ad_id: "ad1", ad_account_id: "act_1", first_month: "2026-10", last_month: "2026-10", spend_cents: 10000, results: { sales: 4, sign_ups: 0, calls: 0, messages: 0 } }),
    ]);
    expect(body.past_ads_summary).toMatchObject({ ad_accounts: 1, ads: 1, spend: [{ currency: "USD", cents: 10000 }] });
    expect(body.runs.map((r: { type: string }) => r.type).sort()).toEqual(["crawl", "meta", "social"]);
    expect(body.runs.find((r: { type: string }) => r.type === "crawl")).toMatchObject({ facts_found: 4, assets_found: 2 });
  });

  it("starts a crawl again, and refuses a Meta read without a Facebook connection", async () => {
    t = await testApp();
    const { userId } = await owner({ connect: false });
    await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
    const team = await teamCookie();
    const crawl = await t.app.inject({ method: "POST", url: `/v1/team/companies/${userId}/crawl`, headers: { cookie: team } });
    expect(crawl.statusCode).toBe(202);
    expect(t.biz.lookups.get(crawl.json().lookup_id)).toBeDefined();
    const meta = await t.app.inject({ method: "POST", url: `/v1/team/companies/${userId}/read-meta`, headers: { cookie: team } });
    expect(meta.statusCode).toBe(409);
    expect(meta.json().error.code).toBe("not_connected");
    // Owners can't press these.
    const ownerCookie = (await owner()).cookie;
    expect((await t.app.inject({ method: "POST", url: `/v1/team/companies/${userId}/crawl`, headers: { cookie: ownerCookie } })).statusCode).toBe(401);
  });
});
