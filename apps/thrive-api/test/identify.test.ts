import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IDENTIFIES_PER_DAY } from "../src/routes/business.js";
import { describeIdentify, facebookPageId, graphFacebookPicture, logoFromPage, matchesOwnerLinks, ownerLinks, sameName, scoreCandidate, toReported } from "../src/lib/identify.js";
import { cookieFrom, reported, testApp, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let cookie: string;
let userId: string;

beforeEach(async () => {
  t = await testApp();
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "rosa@kitchen.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
  cookie = cookieFrom(res.headers["set-cookie"]);
  userId = [...t.mem.users.keys()][0]!;
  t.mem.setStep(userId, "business");
});
afterEach(async () => {
  await t.app.close();
});

const req = (method: "GET" | "POST" | "PUT", url: string, payload?: object) => t.app.inject({ method, url, payload, headers: { cookie } });

const SITE = `<html><head>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Restaurant","name":"Rosa's Kitchen","logo":{"@type":"ImageObject","url":"/img/rosa-logo.png"}}</script>
  <meta property="og:image" content="https://rosaskitchen.com/tacos.jpg">
  </head><body><h1>Rosa’s Kitchen</h1><p>Newark, NJ</p></body></html>`;

async function find(body: object = { name: "Rosas Kitchen", description: "Mexican restaurant", city: "Newark, NJ" }) {
  const res = await req("POST", "/v1/business/identify", body);
  expect(res.statusCode).toBe(202);
  await t.idle();
  const id = res.json().identify_id as string;
  return { id, body: (await req("GET", `/v1/business/identify/${id}`)).json() };
}

describe("POST /v1/business/identify", () => {
  it("finds the business, checks its website and takes the logo from it", async () => {
    t.web.pages["https://rosaskitchen.com/"] = { html: SITE };
    t.identify.results = [[reported()]];
    const { body } = await find();
    expect(t.identify.inputs[0]).toEqual({ name: "Rosas Kitchen", description: "Mexican restaurant", city: "Newark, NJ", foundAt: null, exclude: [] });
    expect(body).toMatchObject({ status: "done", attempt: 1, rejected: false, can_search_again: true });
    expect(body.candidates).toEqual([
      {
        id: "c1",
        name: "Rosa’s Kitchen",
        category: "Mexican restaurant",
        city: "Newark, NJ",
        website: "https://rosaskitchen.com/",
        instagram: "https://www.instagram.com/rosaskitchennj",
        facebook: null,
        logo_url: "https://rosaskitchen.com/img/rosa-logo.png",
        confidence: "high",
        link: "rosaskitchen.com",
      },
    ]);
  });

  it("shows up to 3 likely matches, sure ones first, and drops ones in another city", async () => {
    t.identify.results = [
      [
        reported({ name: "Rosa’s Kitchen", website: null, city: "Jersey City, NJ", evidence: [{ source: "instagram", url: null, matched: ["name", "category"] }] }),
        reported({ name: "Rosa’s Kitchen", website: null, city: "Newark, NJ", evidence: [{ source: "google", url: null, matched: ["name", "city"] }, { source: "yelp", url: null, matched: ["city"] }] }),
        reported({ name: "Rosa’s Kitchen & Bar", website: null, city: null, evidence: [{ source: "yelp", url: null, matched: ["name", "category"] }] }),
      ],
    ];
    const { body } = await find();
    expect(body.candidates.map((c: { name: string; city: string; confidence: string }) => `${c.name} · ${c.city} · ${c.confidence}`)).toEqual([
      "Rosa’s Kitchen · Newark, NJ · high",
      "Rosa’s Kitchen & Bar · Newark, NJ · medium",
    ]);
  });

  it("keeps a match in a nearby town of the typed city, and drops one farther away", async () => {
    t.identify.results = [
      [
        reported({ website: null, city: "Winter Park, FL", in_area: true }),
        reported({ website: null, city: "Tampa, FL", in_area: false }),
        reported({ website: null, city: "Ocoee, FL", in_area: null }),
      ],
    ];
    const { body } = await find({ name: "Rosas Kitchen", description: "Mexican restaurant", city: "Orlando, FL" });
    expect(body.candidates.map((c: { city: string }) => c.city)).toEqual(["Winter Park, FL"]);
  });

  it("takes the logo from the Facebook Page when the website has none", async () => {
    t.web.pages["https://rosaskitchen.com/"] = { html: "<html><body><h1>Rosa’s Kitchen</h1></body></html>" };
    t.fbPictures["https://www.facebook.com/rosaskitchen"] = "https://graph.facebook.com/rosaskitchen/picture?type=large";
    t.identify.results = [[reported({ facebook: "https://www.facebook.com/rosaskitchen" })]];
    const { body } = await find();
    expect(body.candidates[0]).toMatchObject({ website: "https://rosaskitchen.com/", logo_url: "https://graph.facebook.com/rosaskitchen/picture?type=large" });
  });

  it("prefers the website's logo over the Facebook picture", async () => {
    t.web.pages["https://rosaskitchen.com/"] = { html: SITE };
    t.fbPictures["https://www.facebook.com/rosaskitchen"] = "https://graph.facebook.com/rosaskitchen/picture?type=large";
    t.identify.results = [[reported({ facebook: "https://www.facebook.com/rosaskitchen" })]];
    const { body } = await find();
    expect(body.candidates[0].logo_url).toBe("https://rosaskitchen.com/img/rosa-logo.png");
  });

  it("passes \"How do customers find you?\" to the search and saves it", async () => {
    t.identify.results = [[reported()]];
    await find({ name: "Rosas Kitchen", description: "Mexican restaurant", found_at: "  rosaskitchen.com and @rosaskitchennj  " });
    expect(t.identify.inputs[0]).toMatchObject({ foundAt: "rosaskitchen.com and @rosaskitchennj" });
    expect([...t.biz.identifies.values()][0]!.foundAt).toBe("rosaskitchen.com and @rosaskitchennj");
  });

  it("counts a website or handle the owner named as one more source", async () => {
    // Only Google backs this match up, which alone would be "medium".
    t.identify.results = [[reported({ evidence: [{ source: "google", url: null, matched: ["name", "category"] }] })]];
    const { body } = await find({ name: "Rosas Kitchen", description: "Mexican restaurant", found_at: "Instagram @RosasKitchenNJ" });
    expect(body.candidates[0].confidence).toBe("high");
  });

  it("rejects a \"How do customers find you?\" over 500 characters", async () => {
    const res = await req("POST", "/v1/business/identify", { name: "Rosa", description: "Tacos", found_at: "x".repeat(501) });
    expect(res.statusCode).toBe(422);
  });

  it("drops a website that doesn't load and keeps the match on its other sources", async () => {
    t.identify.results = [[reported()]];
    const { body } = await find();
    expect(body.candidates[0]).toMatchObject({ website: null, logo_url: null, link: "instagram.com/rosaskitchennj", confidence: "high" });
  });

  it("ends empty when nothing matches, and allows one more try", async () => {
    t.identify.results = [[reported({ name: "Pizza Planet", evidence: [{ source: "google", url: null, matched: ["city"] }] })]];
    const first = await find();
    expect(first.body).toMatchObject({ status: "empty", attempt: 1, can_search_again: true, candidates: [] });
    const second = await find({ name: "Rosa Kitchen", description: "Mexican restaurant" });
    expect(second.body).toMatchObject({ status: "empty", attempt: 2, can_search_again: false });
    const third = await req("POST", "/v1/business/identify", { name: "Rosa", description: "Tacos" });
    expect(third.statusCode).toBe(409);
    expect(third.json().error.code).toBe("no_tries_left");
  });

  it("doesn't count a search that failed on our side", async () => {
    t.identify.error = new Error("overloaded");
    const first = await find();
    expect(first.body).toMatchObject({ status: "failed", attempt: 1, can_search_again: true });
    t.identify.error = null;
    const second = await find();
    expect(second.body.attempt).toBe(1);
  });

  it("asks for the name and what they do; the city is optional", async () => {
    const res = await req("POST", "/v1/business/identify", { name: " ", description: "" });
    expect(res.statusCode).toBe(422);
    const ok = await req("POST", "/v1/business/identify", { name: "Rosa’s Kitchen", description: "Tacos", city: "" });
    expect(ok.statusCode).toBe(202);
    await t.idle();
    expect(t.identify.inputs[0]!.city).toBeNull();
  });

  it("answers 409 while a search is running", async () => {
    let release!: () => void;
    t.identify.hold = new Promise((r) => (release = r));
    const first = await req("POST", "/v1/business/identify", { name: "Rosa’s Kitchen", description: "Tacos" });
    const again = await req("POST", "/v1/business/identify", { name: "Rosa’s Kitchen", description: "Tacos" });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toMatchObject({ code: "identify_running", identify_id: first.json().identify_id });
    expect((await req("GET", `/v1/business/identify/${first.json().identify_id}`)).json().status).toBe("running");
    release();
    await t.idle();
  });

  it("limits searches per day", async () => {
    for (let i = 0; i < IDENTIFIES_PER_DAY; i++) {
      await t.biz.store.createIdentify(userId, { name: "x", description: "y", city: null, foundAt: null, attempt: 1 });
      await t.biz.store.updateIdentify([...t.biz.identifies.keys()].at(-1)!, { status: "failed" });
    }
    const res = await req("POST", "/v1/business/identify", { name: "Rosa’s Kitchen", description: "Tacos" });
    expect(res.statusCode).toBe(429);
  });

  it("only runs on the business step", async () => {
    t.mem.setStep(userId, "budget");
    expect((await req("POST", "/v1/business/identify", { name: "Rosa’s Kitchen", description: "Tacos" })).statusCode).toBe(409);
  });

  it("hides other people's searches", async () => {
    const { id } = await find();
    t.biz.identifies.get(id)!.userId = "someone-else";
    expect((await req("GET", `/v1/business/identify/${id}`)).statusCode).toBe(404);
  });
});

describe("confirm and reject", () => {
  it("saves the confirmed business and its logo, and the lookup starts from its website", async () => {
    t.web.pages["https://rosaskitchen.com/"] = { html: SITE };
    t.identify.results = [[reported()]];
    const { id } = await find();
    const res = await req("POST", `/v1/business/identify/${id}/confirm`, { candidate_id: "c1" });
    expect(res.statusCode).toBe(200);
    expect(res.json().business).toEqual({
      name: "Rosa’s Kitchen",
      description: "Mexican restaurant",
      city: "Newark, NJ",
      category: "Mexican restaurant",
      website: "https://rosaskitchen.com/",
      logo_url: "https://rosaskitchen.com/img/rosa-logo.png",
      link: "rosaskitchen.com",
      identified: true,
    });
    const b = (await t.biz.store.getBusiness(userId))!;
    expect((await t.gather.store.listAssets(b.id)).map((a) => `${a.kind} ${a.url}`)).toEqual(["logo https://rosaskitchen.com/img/rosa-logo.png"]);

    const resume = (await req("GET", "/v1/business")).json();
    expect(resume.business).toMatchObject({ name: "Rosa’s Kitchen", identified: true, presence: null });
    expect(resume.lookup_id).toBeNull();

    // "How do people buy from you?": their words, with no name; the confirmed site and Instagram seed it.
    const look = await req("POST", "/v1/business", { presence: "Most people order on WhatsApp or call us." });
    expect(look.statusCode).toBe(202);
    await t.idle();
    expect(t.search.inputs[0]).toMatchObject({ name: "Rosa’s Kitchen", website: "https://rosaskitchen.com/" });
    const places = (await req("GET", `/v1/business/lookups/${look.json().lookup_id}`)).json().places;
    expect(places.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(["Your website", "Instagram"]));
    expect(t.web.requested).toContain("https://rosaskitchen.com/");
  });

  it("won't confirm a match that isn't in the search", async () => {
    t.identify.results = [[reported({ website: null })]];
    const { id } = await find();
    expect((await req("POST", `/v1/business/identify/${id}/confirm`, { candidate_id: "c9" })).statusCode).toBe(409);
  });

  it("after a no, the next search leaves out the businesses turned down", async () => {
    t.identify.results = [[reported({ website: null })], [reported({ website: null, name: "Rosa’s Kitchen", city: "Newark, NJ" })]];
    const { id } = await find();
    const no = await req("POST", `/v1/business/identify/${id}/reject`);
    expect(no.json()).toMatchObject({ rejected: true, attempt: 1, can_search_again: true });
    const second = await find();
    expect(t.identify.inputs[1]!.exclude).toEqual([{ name: "Rosa’s Kitchen", website: null, city: "Newark, NJ" }]);
    // The same business reported again isn't offered again.
    expect(second.body).toMatchObject({ status: "empty", attempt: 2, can_search_again: false });
  });

  it("starting over after confirming gives two fresh tries", async () => {
    t.identify.results = [[reported({ website: null })]];
    const first = await find();
    await req("POST", `/v1/business/identify/${first.id}/confirm`, { candidate_id: "c1" });
    t.advance(1000);
    const again = await find();
    expect(again.body.attempt).toBe(1);
  });
});

describe("POST /v1/support/requests", () => {
  it("needs a name and a phone number when the business or a place to sell can't be found", async () => {
    const noName = await req("POST", "/v1/support/requests", { reason: "business_not_found", phone: "(973) 555-0142" });
    expect(noName.statusCode).toBe(422);
    expect(noName.json().error.field).toBe("name");
    const badPhone = await req("POST", "/v1/support/requests", { reason: "business_not_found", name: "Rosa", phone: "12" });
    expect(badPhone.json().error.field).toBe("phone");
    const ok = await req("POST", "/v1/support/requests", { reason: "no_sales_channel", name: "Rosa Martinez", phone: "(973) 555-0142" });
    expect(ok.statusCode).toBe(201);
    expect(t.biz.support.at(-1)).toMatchObject({ reason: "no_sales_channel", name: "Rosa Martinez", channel: "phone", contact: "+19735550142" });
  });
});

describe("identify helpers", () => {
  it("matches names across punctuation and filler words", () => {
    expect(sameName("Rosas Kitchen", "Rosa’s Kitchen")).toBe(true);
    expect(sameName("rosa's kitchen", "Rosa's Kitchen & Bar")).toBe(true);
    expect(sameName("Rosa’s Kitchen", "Pizza Planet")).toBe(false);
  });

  it("scores by how many sources back the match", () => {
    const typed = { name: "Rosa’s Kitchen", city: null };
    expect(scoreCandidate(typed, reported())).toBe("high");
    expect(scoreCandidate(typed, reported({ evidence: [{ source: "google", url: null, matched: ["name", "city"] }] }))).toBe("medium");
    expect(scoreCandidate(typed, reported({ evidence: [{ source: "google", url: null, matched: ["name"] }] }))).toBe("low");
    expect(scoreCandidate({ name: "Rosa’s Kitchen", city: "Newark" }, reported({ city: "Austin, TX" }))).toBe("low");
    expect(scoreCandidate({ name: "Rosa’s Kitchen", city: "Newark" }, reported({ city: "Harrison, NJ", in_area: true }))).toBe("high");
    expect(scoreCandidate({ name: "Rosa’s Kitchen", city: "Newark" }, reported({ city: "Austin, TX", in_area: false }))).toBe("low");
  });

  it("reads websites and handles from the owner's words", () => {
    const links = ownerLinks("Our site https://www.LumenSupply.com/shop, Instagram @lumensupply. Also facebook.com/lumen.supply/ and email hi@lumen.co");
    expect(links).toEqual({ hosts: ["lumensupply.com"], instagram: [], facebook: ["lumen.supply"], handles: ["lumensupply"] });
    expect(ownerLinks(null)).toEqual({ hosts: [], instagram: [], facebook: [], handles: [] });
    expect(matchesOwnerLinks({ website: "https://lumensupply.com/", instagram: null, facebook: null }, links)).toBe(true);
    expect(matchesOwnerLinks({ website: null, instagram: "https://www.instagram.com/LumenSupply", facebook: null }, links)).toBe(true);
    expect(matchesOwnerLinks({ website: "https://other.com/", instagram: null, facebook: null }, links)).toBe(false);
  });

  it("gives the owner's words to the search as clues, fenced off", () => {
    const text = describeIdentify({ name: "Lumen", description: "Gifts", city: null, foundAt: "lumensupply.com", exclude: [] });
    expect(text).toContain("<owner_text>\nlumensupply.com\n</owner_text>");
    expect(describeIdentify({ name: "Lumen", description: "Gifts", city: null, foundAt: null, exclude: [] })).not.toContain("owner_text");
  });

  it("reads the Page from a Facebook link", () => {
    expect(facebookPageId("https://www.facebook.com/TaKoCheena407/")).toBe("TaKoCheena407");
    expect(facebookPageId("https://m.facebook.com/rosas.kitchen?ref=page")).toBe("rosas.kitchen");
    expect(facebookPageId("https://www.facebook.com/profile.php?id=100063512345678")).toBe("100063512345678");
    expect(facebookPageId("https://www.facebook.com/p/Rosas-Kitchen-100063512345678/")).toBe("100063512345678");
    expect(facebookPageId("https://www.facebook.com/people/Rosas-Kitchen/100063512345678/")).toBe("100063512345678");
    expect(facebookPageId("https://www.facebook.com/groups/newarkfood")).toBeNull();
    expect(facebookPageId("https://www.facebook.com/sharer.php?u=x")).toBeNull();
    expect(facebookPageId("https://evil.com/rosaskitchen")).toBeNull();
  });

  it("uses a Facebook picture only when the Page has a real one", async () => {
    const answer = (status: number, body: object) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const real = graphFacebookPicture({ fetch: answer(200, { data: { url: "https://cdn/x.jpg", is_silhouette: false } }) });
    expect(await real("https://www.facebook.com/rosaskitchen")).toBe("https://graph.facebook.com/rosaskitchen/picture?type=large");
    const blank = graphFacebookPicture({ fetch: answer(200, { data: { url: "https://cdn/x.jpg", is_silhouette: true } }) });
    expect(await blank("https://www.facebook.com/rosaskitchen")).toBeNull();
    const missing = graphFacebookPicture({ fetch: answer(400, { error: {} }) });
    expect(await missing("https://www.facebook.com/rosaskitchen")).toBeNull();
    expect(await real("https://www.facebook.com/groups/x")).toBeNull();
  });

  it("picks the logo, never a photo", () => {
    expect(logoFromPage(SITE, "https://rosaskitchen.com/")).toBe("https://rosaskitchen.com/img/rosa-logo.png");
    expect(logoFromPage(`<link rel="apple-touch-icon" href="/apple.png"><meta property="og:image" content="/food.jpg">`, "https://a.com/")).toBe("https://a.com/apple.png");
    expect(logoFromPage(`<img src="/x/brand-logo.svg" alt="">`, "https://a.com/")).toBe("https://a.com/x/brand-logo.svg");
    expect(logoFromPage(`<meta property="og:image" content="/food.jpg">`, "https://a.com/")).toBeNull();
  });

  it("drops malformed matches from the model", () => {
    const out = toReported({
      businesses: [
        { name: "", evidence: [] },
        { name: "Rosa’s Kitchen", website: "rosaskitchen.com", instagram: "@rosaskitchennj", facebook: "https://evil.com/x", phone: "973 555 0142", evidence: [{ source: "google", url: "nope", matched: ["name", 3] }] },
      ],
    });
    expect(out).toEqual([
      expect.objectContaining({
        name: "Rosa’s Kitchen",
        website: "https://rosaskitchen.com/",
        instagram: "https://www.instagram.com/rosaskitchennj",
        facebook: null,
        phone: "+19735550142",
        evidence: [{ source: "google", url: null, matched: ["name"] }],
      }),
    ]);
  });
});
