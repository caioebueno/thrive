import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inlinePlanRunQueue, parseScores, runPlanRun } from "../src/agents/planRun.js";
import { cookieFrom, fakeAgentModel, fakeResearch, fakeEntryDraft, fakePlan, TEAM_EMAIL, testApp, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;

beforeEach(async () => {
  t = await testApp();
});
afterEach(async () => {
  await t.app.close();
});

async function teamCookie(): Promise<string> {
  await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
  const res = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  return cookieFrom(res.headers["set-cookie"]);
}

async function owner(email = "a@kitchen.com", name = "Thrive Kitchen") {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email } });
  await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  const user = [...t.mem.users.values()].find((u) => u.email === email)!;
  const b = await t.biz.store.saveBusiness(user.id, { name, presence: "thrivekitchen.com", phone: null });
  return { user, businessId: b.id };
}

/** Runs the agents with another model, straight through, and returns the run and its messages. */
async function runWith(model: ReturnType<typeof fakeAgentModel>, businessId: string, costCapMicros?: number) {
  const run = await t.planRuns.store.createRun(businessId, "team");
  await runPlanRun({ runs: t.planRuns.store, business: t.biz.store, gather: (t.app.deps.gather), journal: t.journal.store, model: model.model, costCapMicros, now: t.now }, run.id);
  return { run: (await t.planRuns.store.getRun(run.id))!, messages: await t.planRuns.store.listMessages(run.id) };
}

describe("a plan run", () => {
  it("goes through the 5 steps, stops the bottom 2 planners and waits for the owner on the best plan", async () => {
    const { user } = await owner();
    const cookie = await teamCookie();
    const start = await t.app.inject({ method: "POST", url: `/v1/team/companies/${user.id}/plan-runs`, headers: { cookie } });
    expect(start.statusCode).toBe(202);
    await t.idle();

    const res = await t.app.inject({ method: "GET", url: `/v1/team/plan-runs/${start.json().plan_run_id}`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    const run = res.json();
    expect(run).toMatchObject({
      status: "waiting_owner",
      step: 5,
      company: { user_id: user.id, name: "Thrive Kitchen" },
      stopped_agents: ["planner_local", "planner_retargeting"],
      result: { winner: { agent: "planner_content", version: 2 } },
    });
    // 17 agent tasks: data collector, ad researcher (no past ads yet), 4 plans, 4 reviews, 2 rewrites, 4 reviews of the
    // rewrites, the journal writer, at $0.01 each.
    expect(t.agents.tasks).toHaveLength(17);
    expect(run.cost_usd).toBeCloseTo(0.17);

    const lines = run.messages.map((m: { step: number; from: string; to: string[]; attachment: string | null }) => `${m.step} ${m.from} > ${m.to.join(",")} ${m.attachment ?? ""}`.trim());
    expect(lines).toEqual([
      "1 coordinator > data Company brief",
      "1 data > coordinator Facts sheet",
      "1 coordinator > researcher Facts sheet",
      "1 researcher > coordinator Ad research",
      "2 coordinator > planner_promo,planner_content,planner_local,planner_retargeting Facts sheet",
      "2 planner_promo > coordinator Plan v1",
      "2 planner_content > coordinator Plan v1",
      "2 planner_local > coordinator Plan v1",
      "2 planner_retargeting > coordinator Plan v1",
      "3 coordinator > reviewer_audience,reviewer_creative,reviewer_budget,reviewer_data 4 plans",
      "3 reviewer_audience > coordinator Scores",
      "3 reviewer_creative > coordinator Scores",
      "3 reviewer_budget > coordinator Scores",
      "3 reviewer_data > coordinator Scores",
      "4 coordinator > planner_local,planner_retargeting",
      "4 coordinator > planner_content Reviewer notes",
      "4 coordinator > planner_promo Reviewer notes",
      "4 planner_content > coordinator Plan v2",
      "4 planner_promo > coordinator Plan v2",
      "4 coordinator > reviewer_audience,reviewer_creative,reviewer_budget,reviewer_data 2 plans",
      "4 reviewer_audience > coordinator Scores",
      "4 reviewer_creative > coordinator Scores",
      "4 reviewer_budget > coordinator Scores",
      "4 reviewer_data > coordinator Scores",
      "5 coordinator > writer Final plan",
      "5 writer > coordinator Journal entry",
      "5 coordinator > owner",
    ]);
    expect(run.messages.at(-2).text).toBe("Your first plan: a kitchen reel for dinner orders.");

    // The writer's entry waits in Journal to review, as the owner's first plan, with the plan attached to Approve.
    const review = await t.app.inject({ method: "GET", url: "/v1/team/journal", headers: { cookie } });
    const [entry] = review.json().entries;
    expect(review.json().entries).toHaveLength(1);
    expect(entry).toMatchObject({ kind: "first_plan", status: "draft", plan_run_id: run.id, title: "Your first plan: a kitchen reel for dinner orders." });
    expect(entry.for_you[0]).toMatchObject({ kind: "new_ad", urgent: true, title: "Approve your first ad", change: { agent: "planner_content", version: 2 } });
    expect(entry.blocks.map((b: { heading: string }) => b.heading)).toEqual(["The ad", "Each week", "Why this plan"]);
    expect(run.result.journal_entry_id).toBe(entry.id);
    expect(run.messages[15].text).toMatch(/^You're 1st with 5\.0\. Fix planner_content/);

    const list = await t.app.inject({ method: "GET", url: `/v1/team/companies/${user.id}/plan-runs`, headers: { cookie } });
    expect(list.json().plan_runs).toEqual([expect.objectContaining({ id: run.id, status: "waiting_owner", messages: 27 })]);
  });

  it("gives every agent the same company brief, and the rewrite only the top 2 plans", async () => {
    const { user } = await owner();
    const cookie = await teamCookie();
    await t.app.inject({ method: "POST", url: `/v1/team/companies/${user.id}/plan-runs`, headers: { cookie } });
    await t.idle();
    // The data collector and the ad researcher work before the facts note and the research are in the brief.
    const shared = new Set(t.agents.tasks.filter((x) => x.agent !== "data" && x.agent !== "researcher").map((x) => x.system.shared));
    expect(shared.size).toBe(1);
    expect([...shared][0]).toContain("# Thrive Kitchen");
    expect([...shared][0]).toContain("## Data collector's notes\n- Busiest Tuesday to Thursday.");
    const lastReview = t.agents.tasks.filter((x) => x.agent.startsWith("reviewer")).at(-1)!;
    expect(lastReview.agent).toBe("reviewer_data");
    expect([...lastReview.prompt.matchAll(/<plan id="/g)]).toHaveLength(2);
    expect(t.agents.tasks.find((x) => x.agent === "planner_local")!.system.role).toContain("Write one ad plan for this business from one angle: place");
  });

  it("lets only the data collector save what it finds on the web", async () => {
    const { businessId } = await owner();
    const model = fakeAgentModel({
      toolCalls: (task) =>
        task.agent === "data" || task.agent === "planner_promo"
          ? [{ name: "save_finding", input: { key: "hours", value: "11am to 10pm", confidence: "high", source_url: "https://maps.example.com/k", evidence: "Open 11am–10pm" } }]
          : [],
    });
    const { run } = await runWith(model, businessId);
    expect(run.status).toBe("waiting_owner");
    expect(model.toolResults.map((r) => `${r.agent} ${r.isError ? "refused" : "saved"}`)).toEqual(["data saved", "planner_promo refused", "planner_promo refused"]);
    const web = (await t.app.deps.gather.listFacts(businessId)).filter((f) => f.source === "web");
    expect(web).toHaveLength(1);
    // Planners plan with what the data collector found.
    expect(model.tasks.find((x) => x.agent === "planner_promo")!.system.shared).toContain("- Hours: 11am to 10pm");
  });

  it("keeps going when a planner can't write a plan", async () => {
    const { businessId } = await owner();
    const model = fakeAgentModel({ answer: (task) => (task.agent === "planner_promo" && task.submit.name === "submit_plan" ? null : undefined) });
    const { run, messages } = await runWith(model, businessId);
    expect(run.status).toBe("waiting_owner");
    expect(run.stoppedAgents).toEqual(["planner_promo", "planner_retargeting"]);
    expect(messages.find((m) => m.from === "planner_promo")!.text).toBe("I couldn't write a plan.");
  });

  it("rejects a plan with missing parts", async () => {
    const { businessId } = await owner();
    const model = fakeAgentModel({ answer: (task) => (task.submit.name === "submit_plan" ? { ...fakePlan("x"), headline: "" } : undefined) });
    const { run, messages } = await runWith(model, businessId);
    expect(run).toMatchObject({ status: "failed", error: "no_plans" });
    expect(messages.at(-1)!.text).toBe("The run stopped: no planner could write a plan.");
  });

  it("stops at its spending cap", async () => {
    const { businessId } = await owner();
    const { run } = await runWith(fakeAgentModel({ costMicros: 1_000_000 }), businessId, 3_000_000);
    expect(run).toMatchObject({ status: "failed", error: "cost_cap" });
    expect(run.costMicros).toBeGreaterThanOrEqual(3_000_000);
  });

  it("fails clearly without an AI key", async () => {
    const { businessId } = await owner();
    const run = await t.planRuns.store.createRun(businessId, "team");
    const queue = inlinePlanRunQueue({ runs: t.planRuns.store, business: t.biz.store, gather: t.app.deps.gather, journal: t.journal.store, model: null });
    await queue.enqueue(run.id);
    await queue.idle();
    expect(await t.planRuns.store.getRun(run.id)).toMatchObject({ status: "failed", error: "not_configured" });
  });

  it("needs a team session, and a business", async () => {
    const { user } = await owner();
    expect((await t.app.inject({ method: "POST", url: `/v1/team/companies/${user.id}/plan-runs` })).statusCode).toBe(401);
    await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "b@x.com" } });
    await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
    const noBiz = [...t.mem.users.values()].find((u) => u.email === "b@x.com")!;
    const cookie = await teamCookie();
    expect((await t.app.inject({ method: "POST", url: `/v1/team/companies/${noBiz.id}/plan-runs`, headers: { cookie } })).statusCode).toBe(409);
    expect((await t.app.inject({ method: "GET", url: "/v1/team/plan-runs/nope", headers: { cookie } })).statusCode).toBe(404);
  });
});

describe("ad research", () => {
  it("runs when the business has no ads of its own to learn from, and every later agent reads it in the brief", async () => {
    const { businessId } = await owner();
    const model = fakeAgentModel();
    const { messages } = await runWith(model, businessId);
    const researcher = model.tasks.find((x) => x.agent === "researcher")!;
    expect(researcher.submit.name).toBe("submit_ad_research");
    expect(researcher.system.role).toContain("Ad researcher.");
    expect(researcher.system.shared).toContain("## Data collector's notes");
    expect(messages.find((m) => m.to.includes("researcher"))!.text).toBe("They have no past ads we can learn from. Find ads that work for businesses like this one.");
    expect(messages.find((m) => m.from === "researcher")!.text).toMatch(/^1 example ad, 1 pattern\. Taco places/);
    for (const agent of ["planner_promo", "reviewer_creative", "writer"]) {
      const shared = model.tasks.find((x) => x.agent === agent)!.system.shared;
      expect(shared).toContain("## Ad research\n- Taco places");
      expect(shared).toContain("- Priced lunch special: Hacienda Don Cuco has run it since 2024-09.");
      expect(shared).toContain("https://www.facebook.com/ads/library/?id=437693005479177");
    }
  });

  it("uses recent research again instead of paying for it twice, and researches again after 30 days", async () => {
    const { businessId } = await owner();
    await runWith(fakeAgentModel(), businessId);
    t.advance(10 * 86_400_000);
    const again = fakeAgentModel();
    const { messages } = await runWith(again, businessId);
    expect(again.tasks.some((x) => x.agent === "researcher")).toBe(false);
    expect(messages.find((m) => m.attachment === "Ad research")!.text).toBe("Using the ad research from 2026-12-16: it's recent enough.");
    expect(again.tasks.find((x) => x.agent === "planner_local")!.system.shared).toContain("## Ad research (from 2026-12-16)");

    t.advance(25 * 86_400_000);
    const later = fakeAgentModel();
    await runWith(later, businessId);
    expect(later.tasks.filter((x) => x.agent === "researcher")).toHaveLength(1);
  });

  it("is skipped when the business's own ads already show what works", async () => {
    const { businessId } = await owner();
    const month = new Date("2026-11-01");
    await t.app.deps.gather.replacePastAds(
      businessId,
      "r1",
      ["a1", "a2", "a3"].map((adId) => ({
        adAccountId: "act_1", adAccountName: "Ads", currency: "USD", campaignId: "c1", campaignName: "C", adsetId: "s1", adsetName: "S",
        objective: "OUTCOME_SALES", status: "ACTIVE", creativeTitle: null, creativeBody: null, creativeLinkUrl: null, thumbnailUrl: null,
        adId, adName: adId, month, spendCents: 5000, impressions: 1000, clicks: 30, sales: 4, signUps: 0, calls: 0, messages: 0,
      })),
    );
    const model = fakeAgentModel();
    const { run, messages } = await runWith(model, businessId);
    expect(run.status).toBe("waiting_owner");
    expect(model.tasks.some((x) => x.agent === "researcher")).toBe(false);
    expect(messages.some((m) => m.attachment === "Ad research")).toBe(false);
  });

  it("goes on without research when the researcher can't finish", async () => {
    const { businessId } = await owner();
    const model = fakeAgentModel({ answer: (task) => (task.agent === "researcher" ? { ...fakeResearch(), summary: [] } : undefined) });
    const { run, messages } = await runWith(model, businessId);
    expect(run.status).toBe("waiting_owner");
    expect(messages.find((m) => m.from === "researcher")!.text).toBe("I couldn't finish the research. Planning goes ahead without it.");
    expect(model.tasks.find((x) => x.agent === "planner_promo")!.system.shared).not.toContain("## Ad research");
  });
});

describe("score cards", () => {
  it("keep only the plans asked about, with every answer, scores held to 1 to 5", () => {
    const a = (score: number) => ({ score, reason: "r" });
    const full = (s: number) => ({ right_people: a(s), clear_offer: a(s), budget_makes_sense: a(s), stops_the_scroll: a(s), can_measure: a(s) });
    const cards = parseScores(
      {
        plans: [
          { plan_id: "planner_promo", scores: full(9), fix: "f" },
          { plan_id: "planner_promo", scores: full(1), fix: "dup" },
          { plan_id: "planner_other", scores: full(3), fix: "" },
          { plan_id: "planner_local", scores: { right_people: a(3) }, fix: "" },
        ],
      },
      ["planner_promo", "planner_local"],
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]!.scores.right_people.score).toBe(5);
  });
});

describe("the journal writer", () => {
  it("writes a daily entry once the owner already has a published first plan, and nothing when it can't write", async () => {
    const { businessId } = await owner();
    // A published first plan already.
    const first = await t.journal.store.saveDraft(businessId, { ...(await import("../src/journal/sample.js")).sampleDaily("2026-01-01"), kind: "first_plan" } as never);
    if ("entry" in first) await t.journal.store.review(first.entry.id, "published", TEAM_EMAIL, new Date());
    await runWith(fakeAgentModel(), businessId);
    const drafts = await t.journal.store.listByStatus("draft", 10);
    expect(drafts.map((e) => e.kind)).toEqual(["daily"]);

    const { run, messages } = await runWith(fakeAgentModel({ answer: (task) => (task.agent === "writer" ? { title: "" } : undefined) }), businessId);
    expect(run).toMatchObject({ status: "waiting_owner", result: { journal_entry_id: null } });
    expect(messages.at(-1)).toMatchObject({ from: "writer", text: "I couldn't write the entry." });
  });

  it("hands in the ad on our ad schema, and the owner sees it as a preview of the real ad", async () => {
    const { businessId } = await owner();
    const gather = t.app.deps.gather;
    await gather.addAssets(businessId, "crawl", {}, [
      { kind: "photo", url: "https://thrivekitchen.com/tacos.jpg", description: "Tacos on the line" },
      { kind: "logo", url: "https://thrivekitchen.com/logo.png" },
    ]);
    const photo = (await gather.listAssets(businessId)).find((a) => a.kind === "photo")!;
    const ad = {
      type: "ad",
      name: "Taco reel",
      goal: "sales",
      media: { format: "image", image: { asset_id: photo.id } },
      primary_text: "Fresh tacos tonight. Order ahead and skip the line.",
      headline: "2-for-1 tacos",
      call_to_action: "ORDER_NOW",
      destination: { type: "website", url: "https://thrivekitchen.com/order" },
      audience: { summary: "People within 3 miles", locations: [{ name: "Thrive Kitchen", latitude: 28.56, longitude: -81.58, radius_km: 5 }] },
      currency: "USD",
      weekly_budget_cents: 15000,
      why: ["Past ad 'Taco Tuesday' cost $8.57 per result."],
    };
    await runWith(fakeAgentModel({ answer: (task) => (task.agent === "writer" ? { ...fakeEntryDraft(), ad } : undefined) }), businessId);
    const [draft] = await t.journal.store.listByStatus("draft", 10);
    const action = draft!.actions[0]!;
    expect(action.preview).toMatchObject({
      type: "ad_preview",
      page_name: "Thrive Kitchen",
      page_image_url: "https://thrivekitchen.com/logo.png",
      headline: "2-for-1 tacos",
      cta_label: "Order now",
      media: { format: "image", main: { image_url: "https://thrivekitchen.com/tacos.jpg" } },
    });
    expect(action.change).toMatchObject({ proposal: { type: "ad", name: "Taco reel" }, agent: "planner_content", version: 2 });
    expect(draft!.blocks as unknown[]).toEqual([]);
  });

  it("still shows the ad when its video isn't in yet or it has no map point, but keeps it as a draft, not a proposal", async () => {
    const { businessId } = await owner();
    const ad = {
      type: "ad",
      name: "Pizza video",
      goal: "sales",
      media: { format: "video", video: { asset_id: "needed" } },
      primary_text: "Chicken, bacon and cream cheese on a crispy Brazilian crust. Open 6 to 10 PM. $0 delivery fee on your first DoorDash order. Tap to order.",
      headline: "Order on DoorDash",
      call_to_action: "ORDER_NOW",
      destination: { type: "website", url: "https://www.doordash.com/store/thrive-kitchen" },
      audience: { summary: "People in Winter Garden at dinner time", locations: [{ name: "Winter Garden" }] },
      currency: "USD",
      weekly_budget_cents: 10000,
      why: ["You've never run an ad."],
    };
    await runWith(fakeAgentModel({ answer: (task) => (task.agent === "writer" ? { ...fakeEntryDraft(), ad } : undefined) }), businessId);
    const [draft] = await t.journal.store.listByStatus("draft", 10);
    const action = draft!.actions[0]!;
    expect(action.preview).toMatchObject({ type: "ad_preview", headline: "Order on DoorDash", domain: "doordash.com", media: { format: "video" } });
    expect((action.preview as { primary_text: string }).primary_text).toBe("Chicken, bacon and cream cheese on a crispy Brazilian crust. Open 6 to 10 PM. $0 delivery fee on your first DoorDash order.");
    expect(action.change).not.toHaveProperty("proposal");
    expect(action.change).toMatchObject({ ad_draft: { name: "Pizza video" }, ad_missing_assets: ["needed"] });
    expect((action.change as { ad_fixed: string[] }).ad_fixed).toEqual(["primary_text cut to 125 characters", "area has no map point yet"]);
    expect(draft!.blocks as unknown[]).toEqual([]);
  });

  it("falls back to the written ad when the writer's ad is missing what a preview needs", async () => {
    const { businessId } = await owner();
    const ad = { type: "ad", name: "Made up", goal: "sales", media: { format: "image", image: { asset_id: "nope" } } };
    await runWith(fakeAgentModel({ answer: (task) => (task.agent === "writer" ? { ...fakeEntryDraft(), ad } : undefined) }), businessId);
    const [draft] = await t.journal.store.listByStatus("draft", 10);
    expect(draft!.actions[0]!.preview ?? null).toBeNull();
    expect((draft!.blocks as { heading?: string }[]).map((b) => b.heading)).toEqual(["The ad", "Each week", "Why this plan"]);
  });
});
