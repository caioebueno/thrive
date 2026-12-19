import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encrypt } from "../src/lib/crypto.js";
import { graphClient, MetaError } from "../src/lib/meta.js";
import { setupReadyEmailContent } from "../src/lib/email.js";
import { sampleDaily } from "../src/journal/sample.js";
import { account, cookieFrom, page, TEAM_EMAIL, testApp, TOKEN_KEY, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
let cookie: string;
let userId: string;

/** Signs in on the budget step, ready to start setting up. */
async function onBudget(opts: Parameters<typeof testApp>[0] = {}) {
  t = await testApp(opts);
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent[0]!.link)}` });
  cookie = cookieFrom(res.headers["set-cookie"]);
  userId = [...t.mem.users.keys()][0]!;
  t.mem.connections.set(userId, {
    metaUserId: "meta-user-1",
    accessTokenEnc: encrypt("token-1", TOKEN_KEY),
    adAccountId: "act_1",
    adAccountName: "Thrive ads",
    adAccountCurrency: "USD",
    pageId: "p1",
    pageName: "Thrive",
  });
  const b = await t.biz.store.saveBusiness(userId, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
  t.mem.users.get(userId)!.business = { id: b.id, name: b.name };
  t.mem.setStep(userId, "budget");
}

const req = (method: "GET" | "PUT" | "POST", url: string, payload?: object) =>
  t.app.inject({ method, url, payload, headers: { cookie } });
const startSettingUp = () => req("PUT", "/v1/budget", { weekly_amount_cents: 10000 });

/** The team adds an entry of this kind for the owner and publishes it. */
let team = "";
async function publish(kind: "first_plan" | "daily", date = "2026-12-14") {
  if (!team) {
    await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
    const login = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
    team = cookieFrom(login.headers["set-cookie"]);
  }
  const added = await t.app.inject({
    method: "POST",
    url: `/v1/team/companies/${userId}/journal`,
    headers: { cookie: team },
    payload: { ...sampleDaily(date), kind },
  });
  expect(added.statusCode).toBe(201);
  const res = await t.app.inject({ method: "POST", url: `/v1/team/journal/${added.json().entry.id}/publish`, headers: { cookie: team } });
  expect(res.statusCode).toBe(200);
}

afterEach(async () => {
  team = "";
  await t.app.close();
});

describe("setting up", () => {
  beforeEach(() => onBudget());

  it("starts when the budget is saved, and stays on Setting up until the first plan is published", async () => {
    expect((await startSettingUp()).statusCode).toBe(200);
    expect(t.setupJobs).toEqual([{ setupId: "setup_1", attempt: 1 }]);

    const running = await req("GET", "/v1/setup");
    expect(running.json()).toEqual({
      status: "running",
      business_name: "Thrive Kitchen",
      notify_email: "owner@business.com",
      error: null,
    });

    await t.idle();
    // Done on Meta, and the owner's Meta history is read in the background for the agents...
    expect(t.setup.get("setup_1")).toMatchObject({
      status: "ready",
      steps: [
        { key: "meta_access", state: "done" },
        { key: "campaign", state: "skipped", detail: "SETUP_CREATE_PAUSED_CAMPAIGN is off" },
      ],
    });
    expect(t.metaReadIds).toHaveLength(1);
    // Once it's read, the agents run and their first plan waits in Journal to review.
    const drafts = await t.journal.store.listByStatus("draft", 10);
    expect(drafts.map((e) => e.kind)).toEqual(["first_plan"]);
    // ...but the owner keeps seeing Setting up: there's no first plan yet.
    expect((await req("GET", "/v1/setup")).json()).toMatchObject({ status: "running", error: null });
    expect(t.mem.users.get(userId)!.step).toBe("setting_up");
    expect(t.readyEmails).toEqual([]);

    // Another kind of entry doesn't open the app.
    await publish("daily", "2026-12-13");
    expect(t.mem.users.get(userId)!.step).toBe("setting_up");

    await publish("first_plan");
    expect((await req("GET", "/v1/setup")).json()).toMatchObject({ status: "ready", error: null });
    expect((await req("GET", "/v1/me")).json().onboarding.step).toBe("ready");
    expect(t.readyEmails).toEqual([
      { to: "owner@business.com", businessName: "Thrive Kitchen", link: "https://web.test/journal" },
    ]);
    expect(t.setup.get("setup_1")!.steps.at(-1)).toEqual({ key: "email", state: "done" });

    // A later first plan (a replaced one, say) doesn't email again.
    await publish("first_plan", "2026-12-15");
    expect(t.readyEmails).toHaveLength(1);
  });

  it("keeps an owner already marked ready on Setting up until their first plan is published", async () => {
    await onBudget();
    t.mem.setStep(userId, "ready"); // finished setup before owners waited for a first plan
    expect((await req("GET", "/v1/me")).json().onboarding.step).toBe("setting_up");
    expect((await req("GET", "/v1/setup")).json()).toMatchObject({ status: "running" });

    await publish("daily", "2026-12-13");
    expect((await req("GET", "/v1/me")).json().onboarding.step).toBe("setting_up");

    await publish("first_plan");
    expect((await req("GET", "/v1/me")).json().onboarding.step).toBe("ready");
    expect((await req("GET", "/v1/setup")).json()).toMatchObject({ status: "ready" });
  });

  it("only reads from Meta while the paused-campaign flag is off", async () => {
    await startSettingUp();
    await t.idle();
    expect(t.meta.campaigns).toEqual([]);
    expect(t.setup.get("setup_1")!.metaCampaignId).toBeNull();
  });

  it("is not reachable before the budget step, and needs a session", async () => {
    t.mem.setStep(userId, "business");
    expect((await req("GET", "/v1/setup")).json().error.code).toBe("wrong_step");
    expect((await t.app.inject({ method: "GET", url: "/v1/setup" })).statusCode).toBe(401);
  });

  it("starts setup on load when the budget was saved before setup existed", async () => {
    t.mem.setStep(userId, "setting_up");
    expect((await req("GET", "/v1/setup")).json().status).toBe("running");
    expect(t.setupJobs).toHaveLength(1);
    await req("GET", "/v1/setup");
    expect(t.setupJobs).toHaveLength(1);
  });

  it("fails with a message that says what to do, and runs again on Try again", async () => {
    t.meta.adAccounts = [account({ hasPaymentMethod: false })];
    await startSettingUp();
    await t.idle();
    const failed = (await req("GET", "/v1/setup")).json();
    expect(failed).toMatchObject({
      status: "failed",
      error: { code: "no_payment_method", message: "Your ad account needs a payment method. Add one in Meta, then try again." },
    });
    expect(t.mem.users.get(userId)!.step).toBe("setting_up");
    expect(t.readyEmails).toEqual([]);

    t.meta.adAccounts = [account()];
    const retry = await req("POST", "/v1/setup/retry");
    expect(retry.statusCode).toBe(202);
    expect(t.setupJobs.at(-1)).toEqual({ setupId: "setup_1", attempt: 2 });
    await t.idle();
    expect(t.setup.get("setup_1")).toMatchObject({ status: "ready", error: null });
    expect((await req("GET", "/v1/setup")).json()).toMatchObject({ status: "running", error: null });
  });

  it("refuses Try again while setup is running", async () => {
    await startSettingUp();
    const retry = await req("POST", "/v1/setup/retry");
    expect(retry.statusCode).toBe(409);
    expect(retry.json().error.code).toBe("not_failed");
  });

  it.each([
    ["the ad account is gone", () => (t.meta.adAccounts = [account({ id: "act_2" })]), "ad_account_missing"],
    ["the ad account is disabled", () => (t.meta.adAccounts = [account({ accountStatus: 2 })]), "ad_account_inactive"],
    ["the Page is gone", () => (t.meta.pages = [page({ id: "p2" })]), "page_missing"],
    ["the token expired", () => (t.meta.assetsError = new MetaError("expired", 400, 190, true)), "reconnect"],
    ["Meta is down", () => (t.meta.assetsError = new MetaError("down", 500, 2, false)), "meta_error"],
  ])("fails when %s", async (_why, arrange, code) => {
    arrange();
    await startSettingUp();
    await t.idle();
    expect((await req("GET", "/v1/setup")).json().error.code).toBe(code);
  });

  it("shows a run that never finished as failed after 10 minutes, so it can be tried again", async () => {
    await startSettingUp();
    t.advance(11 * 60_000);
    expect((await req("GET", "/v1/setup")).json().error.code).toBe("stalled");
    expect((await req("POST", "/v1/setup/retry")).statusCode).toBe(202);
  });

  it("ignores a run replaced by Try again", async () => {
    t.meta.assetsError = new MetaError("down", 500, 2, false);
    await startSettingUp();
    await t.idle();
    t.meta.assetsError = null;
    await req("POST", "/v1/setup/retry");
    // The first job, delivered again late, does nothing: only attempt 2 runs.
    await t.app.deps.setups.enqueue({ setupId: "setup_1", attempt: 1 });
    await t.idle();
    expect(t.metaReadIds).toHaveLength(1);
    expect(t.setup.get("setup_1")).toMatchObject({ status: "ready", attempt: 2 });
  });

  it("is still ready when the email fails", async () => {
    t.mail.readyError = new Error("Resend down");
    await startSettingUp();
    await t.idle();
    await publish("first_plan");
    expect((await req("GET", "/v1/setup")).json().status).toBe("ready");
    expect(t.setup.get("setup_1")!.steps.at(-1)).toMatchObject({ key: "email", state: "failed" });
  });

  it("shows failed when the queue can't take the job", async () => {
    const enqueue = t.app.deps.setups.enqueue;
    t.app.deps.setups.enqueue = async () => {
      throw new Error("no redis");
    };
    expect((await startSettingUp()).statusCode).toBe(200);
    expect((await req("GET", "/v1/setup")).json().error.code).toBe("queue_unavailable");
    t.app.deps.setups.enqueue = enqueue;
    expect((await req("POST", "/v1/setup/retry")).statusCode).toBe(202);
  });
});

describe("the paused campaign flag", () => {
  beforeEach(() => onBudget({ createPausedCampaign: true }));

  it("makes one campaign, once, even across Try again", async () => {
    t.mail.readyError = null;
    await startSettingUp();
    await t.idle();
    expect(t.meta.campaigns).toEqual([{ adAccountId: "act_1", name: "Thrive · Thrive Kitchen" }]);
    expect(t.setup.get("setup_1")).toMatchObject({ metaCampaignId: "cmp_1" });

    // Ran again (a failure after the campaign, then Try again): no second campaign.
    t.setup.get("setup_1")!.status = "failed";
    t.mem.setStep(userId, "setting_up");
    await req("POST", "/v1/setup/retry");
    await t.idle();
    expect(t.meta.campaigns).toHaveLength(1);
  });
});

describe("Meta's campaign call", () => {
  it("creates it PAUSED, with no budget", async () => {
    const calls: { url: string; method: string }[] = [];
    const client = graphClient({
      appId: "a",
      appSecret: "s",
      version: "v21.0",
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET" });
        return new Response(JSON.stringify({ id: "120" }), { status: 200 });
      }) as typeof fetch,
    });
    expect(await client.createPausedCampaign("tok", "act_1", "Thrive · A")).toBe("120");
    const u = new URL(calls[0]!.url);
    expect(calls[0]!.method).toBe("POST");
    expect(u.pathname).toBe("/v21.0/act_1/campaigns");
    expect(u.searchParams.get("status")).toBe("PAUSED");
    expect([...u.searchParams.keys()].filter((k) => /budget/.test(k) && k !== "is_adset_budget_sharing_enabled")).toEqual([]);
  });
});

describe("ready email", () => {
  it("names the business and links to the app, without promises", () => {
    const c = setupReadyEmailContent({ to: "a@b.co", businessName: "<Ana's>", link: "https://web.test/journal" });
    expect(c.subject).toBe("Your first day on Thrive is ready");
    expect(c.html).toContain("&#60;Ana&#39;s&#62;");
    expect(c.text).toContain("https://web.test/journal");
  });
});
