import { beforeEach, describe, expect, it } from "vitest";
import { companyBrief, pastAdTotals, searchCompany } from "../src/agents/companyData.js";
import { adResearchNeed } from "../src/agents/planRun.js";
import { startAgentData, type AgentDataSession } from "../src/agents/session.js";
import { parseLibraryAds, type AdLibrarySource, type LibrarySearch } from "../src/lib/adLibrary.js";
import { AGENT_IDS, AGENT_TOOLS, runTool, toolsFor } from "../src/agents/tools.js";
import type { PastAdRow } from "../src/lib/gather.js";
import { memoryBusinessStore, memoryGatherStore } from "./helpers.js";

const now = new Date("2026-12-16T12:00:00Z");
const clock = () => now;

function ad(p: Partial<PastAdRow> & Pick<PastAdRow, "adId" | "adName" | "month">): PastAdRow {
  return {
    adAccountId: "act_1", adAccountName: "Kitchen Ads", currency: "USD", campaignId: "c1", campaignName: "Lunch", adsetId: "s1", adsetName: "Austin",
    objective: "OUTCOME_SALES", status: "PAUSED", creativeTitle: null, creativeBody: null, creativeLinkUrl: null, thumbnailUrl: null,
    spendCents: 0, impressions: 0, clicks: 0, sales: 0, signUps: 0, calls: 0, messages: 0, ...p,
  };
}

let biz: ReturnType<typeof memoryBusinessStore>;
let gather: ReturnType<typeof memoryGatherStore>;
let session: AgentDataSession;
let otherBusinessId: string;

beforeEach(async () => {
  biz = memoryBusinessStore(clock);
  gather = memoryGatherStore(biz, clock);
  const b = await biz.store.saveBusiness("u1", { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
  await biz.store.saveBudget("u1", { weeklyCents: 15000, currency: "USD", requestKey: null, at: now });
  await biz.store.addPlaces(b.id, null, [{ kind: "website", name: "Your website", label: "Online orders", url: "https://thrivekitchen.com", confidence: "high", origin: "input" }]);
  await biz.store.confirmPlaces(b.id);
  await gather.store.saveFacts(b.id, "crawl", { lookupId: "l1" }, [
    { key: "offer.main", value: ["Tacos", "Burritos", "Catering"], confidence: "high", sourceUrl: "https://thrivekitchen.com/menu", evidence: "Tacos, burritos and catering" },
    { key: "offer.promotions", value: ["Free delivery over $30"], confidence: "high", sourceUrl: "https://thrivekitchen.com", evidence: "Free delivery on orders over $30" },
    { key: "hours", value: "Tue to Sun, 11am to 10pm", confidence: "low", sourceUrl: "https://thrivekitchen.com" },
  ]);
  await gather.store.addAssets(b.id, "crawl", {}, [
    { kind: "photo", url: "https://cdn.example/tacos.jpg", description: "Close-up of three tacos with lime, warm light" },
    { kind: "photo", url: "https://cdn.example/team.jpg", description: "The kitchen team smiling at the counter" },
    { kind: "logo", url: "https://cdn.example/logo.svg", description: "Logo" },
  ]);
  await gather.store.replacePastAds(b.id, "r1", [
    ad({ adId: "a1", adName: "Taco Tuesday", month: new Date("2026-10-01"), spendCents: 20000, impressions: 10000, clicks: 200, sales: 20, creativeTitle: "2-for-1 tacos every Tuesday" }),
    ad({ adId: "a1", adName: "Taco Tuesday", month: new Date("2026-11-01"), spendCents: 10000, impressions: 5000, clicks: 100, sales: 10, messages: 5 }),
    ad({ adId: "a2", adName: "Office lunch", month: new Date("2026-11-01"), spendCents: 15000, impressions: 8000, clicks: 40 }),
    ad({ adId: "a3", adName: "Old promo", month: new Date("2024-01-01"), spendCents: 5000, sales: 1 }),
  ]);
  // Another business, whose data must never show up.
  const other = await biz.store.saveBusiness("u2", { name: "Other Bakery", presence: "bakery.com", phone: null });
  otherBusinessId = other.id;
  await gather.store.saveFacts(other.id, "crawl", {}, [{ key: "offer.main", value: ["Croissants"], confidence: "high" }]);

  session = (await startAgentData({ business: biz.store, gather: gather.store, now: clock }, "u1"))!;
});

describe("company brief", () => {
  it("is one page of what matters, with unsure facts marked and gaps listed", () => {
    const brief = session.brief;
    expect(brief).toContain("# Thrive Kitchen");
    expect(brief).toContain("- Main products or services: Tacos; Burritos; Catering");
    expect(brief).toContain("- Hours: Tue to Sun, 11am to 10pm (unsure)");
    expect(brief).toContain("- Your website (Online orders): https://thrivekitchen.com");
    expect(brief).toContain("- Weekly budget: $150 a week");
    expect(brief).toContain('"Taco Tuesday": $8.57 per result, 35 results, $300.00 spent');
    expect(brief).toContain('No results in the last 12 months: "Office lunch", $150.00 spent');
    expect(brief).toMatch(/## We don't know yet\n- offer\.prices, audience/);
    expect(brief).not.toContain("Croissants");
    expect(brief.length).toBeLessThan(7000);
  });

  it("is the same text for the same data, so it can be cached", () => {
    expect(companyBrief(session.data)).toBe(session.brief);
  });
});

describe("past ads", () => {
  it("adds months up per ad, with cost per result, and can limit to recent months", () => {
    const all = pastAdTotals(session.data, { groupBy: "ad" });
    expect(all.rows.map((r) => r.id)).toEqual(["a1", "a2", "a3"]);
    expect(all.rows[0]).toMatchObject({ spend_cents: 30000, results: 35, sales: 30, messages: 5, months: 2, cost_per_result: "$8.57", ctr: "2.00%", headline: "2-for-1 tacos every Tuesday" });
    const recent = pastAdTotals(session.data, { groupBy: "ad", months: 12, sort: "cost_per_result" });
    expect(recent.rows.map((r) => r.id)).toEqual(["a1", "a2"]);
    const months = pastAdTotals(session.data, { groupBy: "month" });
    expect(months.rows.map((r) => r.id)).toEqual(["2026-11", "2026-10", "2024-01"]);
  });
});

describe("search", () => {
  it("finds facts, ad copy and photos by words, best first", () => {
    const hits = searchCompany(session.data, "tacos tuesday");
    expect(hits[0]).toMatchObject({ type: "past_ad", id: "a1" });
    expect(hits.map((h) => h.type)).toEqual(expect.arrayContaining(["fact", "asset"]));
    expect(searchCompany(session.data, "deliver")[0]).toMatchObject({ type: "fact" });
    expect(searchCompany(session.data, "croissants")).toEqual([]);
  });
});

describe("agent tools", () => {
  it("gives every agent the read tools, and web search only to the data collector, the ad researcher and the data checker", () => {
    for (const id of AGENT_IDS) {
      expect(AGENT_TOOLS[id]).toEqual(expect.arrayContaining(["get_facts", "get_past_ads", "find_assets", "search_company_data"]));
    }
    const withWeb = AGENT_IDS.filter((id) => AGENT_TOOLS[id].includes("web_search"));
    expect(withWeb).toEqual(["data", "researcher", "reviewer_data"]);
    expect(AGENT_IDS.filter((id) => AGENT_TOOLS[id].includes("search_ad_library"))).toEqual(["researcher"]);
    // The Ad Library is only offered when it's connected.
    const names = (has: boolean) => toolsFor("researcher", { adLibrary: has }).map((t) => ("name" in t ? t.name : ""));
    expect(names(false)).not.toContain("search_ad_library");
    expect(names(true)).toContain("search_ad_library");
    expect(AGENT_IDS.filter((id) => AGENT_TOOLS[id].includes("save_finding"))).toEqual(["data"]);
    expect(toolsFor("data").map((t) => ("name" in t ? t.name : ""))).toContain("web_search");
    expect(toolsFor("planner_promo").map((t) => ("name" in t ? t.name : ""))).not.toContain("web_search");
  });

  it("answers facts with source and quote, and says when something is unknown", async () => {
    const res = await runTool(session.contextFor("planner_promo"), "get_facts", { keys: ["offer"] });
    const body = JSON.parse(res.content);
    expect(body.facts.map((f: { key: string }) => f.key)).toEqual(["offer.main", "offer.promotions"]);
    expect(body.facts[0]).toMatchObject({ source: "crawl", source_url: "https://thrivekitchen.com/menu", evidence: "Tacos, burritos and catering" });
    const none = JSON.parse((await runTool(session.contextFor("planner_promo"), "get_facts", { keys: ["audience"] })).content);
    expect(none.note).toMatch(/unknown/);
  });

  it("finds photos by their description", async () => {
    const res = JSON.parse((await runTool(session.contextFor("reviewer_creative"), "find_assets", { kind: "photo", query: "tacos close-up" })).content);
    expect(res.assets.map((a: { url: string }) => a.url)).toEqual(["https://cdn.example/tacos.jpg"]);
  });

  it("refuses a tool the agent doesn't have", async () => {
    const res = await runTool(session.contextFor("planner_local"), "save_finding", { key: "hours", value: "x", confidence: "high", source_url: "https://a.com", evidence: "x y z" });
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.content).error).toMatch(/don't have/);
  });

  it("lets the data collector save a web finding with its page and quote, and other agents then see it", async () => {
    const res = await runTool(session.contextFor("data"), "save_finding", {
      key: "proof.reviews", value: ["4.7 stars from 212 Google reviews"], confidence: "high",
      source_url: "https://maps.example.com/thrive-kitchen", evidence: "4.7 (212 reviews)",
    });
    expect(res.isError).toBe(false);
    const stored = [...gather.facts.values()].filter((f) => f.source === "web");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ key: "proof.reviews", sourceUrl: "https://maps.example.com/thrive-kitchen" });
    const seen = JSON.parse((await runTool(session.contextFor("reviewer_data"), "get_facts", { keys: ["proof.reviews"] })).content);
    expect(seen.facts[0]).toMatchObject({ source: "web", value: ["4.7 stars from 212 Google reviews"] });
  });

  it("won't save a finding without an https page or a quote, or over the owner's answers", async () => {
    const ctx = session.contextFor("data");
    expect((await runTool(ctx, "save_finding", { key: "hours", value: "9 to 5", confidence: "high", source_url: "http://a.com", evidence: "open 9 to 5" })).isError).toBe(true);
    expect((await runTool(ctx, "save_finding", { key: "hours", value: "9 to 5", confidence: "high", source_url: "https://a.com" })).isError).toBe(true);
    expect((await runTool(ctx, "save_finding", { key: "budget.weekly", value: "$1", confidence: "high", source_url: "https://a.com", evidence: "abc" })).isError).toBe(true);
    expect([...gather.facts.values()].filter((f) => f.source === "web")).toHaveLength(0);
  });

  it("never returns another business's data", async () => {
    const ctx = session.contextFor("coordinator");
    const all = [
      await runTool(ctx, "get_facts", {}),
      await runTool(ctx, "search_company_data", { query: "croissants" }),
      await runTool(ctx, "find_assets", {}),
      await runTool(ctx, "get_past_ads", { group_by: "campaign" }),
    ].map((r) => r.content).join("\n");
    expect(all).not.toContain("Croissants");
    expect(all).not.toContain(otherBusinessId);
  });
});

describe("Meta's Ad Library", () => {
  const day = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
  const answer = {
    success: true,
    searchResults: [
      { ad_archive_id: "111111", page_name: "New Taco Truck", start_date: day("2026-12-10"), collation_count: 1, snapshot: { body: { text: "Grand opening!" }, display_format: "IMAGE", images: [{ resized_image_url: "https://img.example/1.jpg" }], cta_type: "ORDER_NOW", cta_text: "Order now" } },
      { ad_archive_id: "222222", page_name: "Hacienda Don Cuco", start_date: day("2024-09-27"), collation_count: 3, snapshot: { body: { text: "Our new  lunch special:\nthree street tacos" }, display_format: "VIDEO", videos: [{ video_preview_image_url: "https://img.example/2.jpg" }], link_url: "https://doncuco.example/order", cta_type: "ORDER_NOW", cta_text: "Order now" } },
      { ad_archive_id: "222222", page_name: "Duplicate", start_date: day("2020-01-01"), snapshot: {} },
      { ad_archive_id: "333333", page_name: "Catalog Shop", start_date: day("2025-06-01"), snapshot: { body: { text: "{{product.brand}}" }, display_format: "DCO", cards: [{ title: "Tacos", link_url: "http://insecure.example" }, { title: "Burritos" }], cta_type: "NO_BUTTON" } },
      { page_name: "No id" },
    ],
  };

  it("reads ads longest-running first, with the parts an agent needs and nothing it can't trust", () => {
    const ads = parseLibraryAds(answer, now);
    expect(ads.map((a) => [a.page, a.running_since, a.days_running, a.format])).toEqual([
      ["Hacienda Don Cuco", "2024-09-27", 810, "video"],
      ["Catalog Shop", "2025-06-01", 563, "carousel"],
      ["New Taco Truck", "2026-12-10", 6, "image"],
    ]);
    expect(ads[0]).toMatchObject({
      url: "https://www.facebook.com/ads/library/?id=222222",
      versions: 3,
      text: "Our new lunch special: three street tacos",
      button: "Order now",
      link: "https://doncuco.example/order",
      image_url: "https://img.example/2.jpg",
    });
    // A dynamic ad's placeholder isn't words, a plain-http link isn't kept, and "no button" isn't a button.
    expect(ads[1]).toMatchObject({ text: "", headline: "Tacos", link: null, button: null });
    expect(parseLibraryAds({ success: true }, now)).toEqual([]);
  });

  function withLibrary(ads = parseLibraryAds(answer, now)) {
    const asked: LibrarySearch[] = [];
    const source: AdLibrarySource = {
      async search(q) {
        asked.push(q);
        return ads;
      },
    };
    return { asked, source };
  }

  it("lets the ad researcher search it, up to 4 times a run", async () => {
    const lib = withLibrary();
    const s = (await startAgentData({ business: biz.store, gather: gather.store, now: clock }, "u1", lib.source))!;
    const first = JSON.parse((await runTool(s.contextFor("researcher"), "search_ad_library", { query: "tacos lunch special", country: "us" })).content);
    expect(lib.asked).toEqual([{ query: "tacos lunch special", country: "US" }]);
    expect(first.ads[0].page).toBe("Hacienda Don Cuco");
    expect(first).toMatchObject({ long_running: 2, searches_left: 3 });
    for (let i = 0; i < 3; i++) await runTool(s.contextFor("researcher"), "search_ad_library", { query: "tacos", country: "ALL" });
    const fifth = await runTool(s.contextFor("researcher"), "search_ad_library", { query: "tacos", country: "US" });
    expect(fifth.isError).toBe(true);
    expect(JSON.parse(fifth.content).error).toMatch(/used all 4/);
    expect(lib.asked).toHaveLength(4);
  });

  it("is refused to everyone else, and says so when it isn't connected", async () => {
    const lib = withLibrary();
    const s = (await startAgentData({ business: biz.store, gather: gather.store, now: clock }, "u1", lib.source))!;
    const planner = await runTool(s.contextFor("planner_content"), "search_ad_library", { query: "tacos", country: "US" });
    expect(JSON.parse(planner.content).error).toMatch(/don't have/);
    const none = await runTool(session.contextFor("researcher"), "search_ad_library", { query: "tacos", country: "US" });
    expect(JSON.parse(none.content).error).toMatch(/isn't connected/);
    expect(lib.asked).toHaveLength(0);
  });

  it("tells the agent when a search fails, without stopping it", async () => {
    const source: AdLibrarySource = { search: async () => Promise.reject(new Error("502")) };
    const s = (await startAgentData({ business: biz.store, gather: gather.store, now: clock }, "u1", source))!;
    const res = await runTool(s.contextFor("researcher"), "search_ad_library", { query: "tacos", country: "US" });
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.content).error).toMatch(/failed/);
  });
});

describe("when a run researches ads", () => {
  it("researches when too few of the business's own ads brought results in the last 12 months", () => {
    // Only Taco Tuesday brought results in the last 12 months.
    expect(adResearchNeed(session.data)).toBe("Only 1 of their ads in the last 12 months brought results, too few to show what works.");
  });

  it("skips it when their own ads show enough", async () => {
    const rows = session.data.pastAds;
    session.data.pastAds = [...rows, ...["b1", "b2"].map((adId) => ({ ...rows[0]!, adId, adName: adId }))];
    expect(adResearchNeed(session.data)).toBeNull();
  });
});
