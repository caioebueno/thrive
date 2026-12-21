import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sampleDaily, sampleFirstPlan, sampleWeekly } from "../src/journal/sample.js";
import { cookieFrom, TEAM_EMAIL, testApp, tokenFrom } from "./helpers.js";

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

async function owner(email = "a@kitchen.com") {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  const user = [...t.mem.users.values()].find((u) => u.email === email)!;
  const b = await t.biz.store.saveBusiness(user.id, { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
  return { user, businessId: b.id, cookie: cookieFrom(res.headers["set-cookie"]) };
}

describe("the journal", () => {
  it("shows the owner only entries the team published, newest first", async () => {
    const o = await owner();
    const team = await teamCookie();
    const add = (body: object) => t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: body });

    const weekly = await add(sampleWeekly("2026-12-13"));
    expect(weekly.statusCode).toBe(201);
    expect(weekly.json().entry).toMatchObject({ status: "draft", date: "2026-12-13", kind: "weekly" });
    const daily = await add(sampleDaily("2026-12-14"));
    expect(daily.json().entry.for_you).toHaveLength(2);

    // Drafts stay with the team.
    let res = await t.app.inject({ method: "GET", url: "/v1/journal", headers: { cookie: o.cookie } });
    expect(res.json()).toEqual({ entries: [], next_before: null });

    for (const e of [weekly, daily]) {
      const pub = await t.app.inject({ method: "POST", url: `/v1/team/journal/${e.json().entry.id}/publish`, headers: { cookie: team } });
      expect(pub.json().entry).toMatchObject({ status: "published", reviewed_by: TEAM_EMAIL });
    }

    res = await t.app.inject({ method: "GET", url: "/v1/journal", headers: { cookie: o.cookie } });
    const { entries } = res.json();
    expect(entries.map((e: { date: string }) => e.date)).toEqual(["2026-12-14", "2026-12-13"]);
    expect(entries[0].for_you[1]).toMatchObject({ title: "Move $3 a day from late night to lunch", status: "waiting", preview: { type: "money_split" } });
    // What Approve changes in Meta is for us, not the owner.
    expect(entries[0].for_you[1]).not.toHaveProperty("change");
    expect(entries[0]).not.toHaveProperty("status");

    // Pages back in time.
    res = await t.app.inject({ method: "GET", url: "/v1/journal?limit=1", headers: { cookie: o.cookie } });
    expect(res.json().next_before).toBe("2026-12-14");
    res = await t.app.inject({ method: "GET", url: "/v1/journal?limit=1&before=2026-12-14", headers: { cookie: o.cookie } });
    expect(res.json().entries.map((e: { date: string }) => e.date)).toEqual(["2026-12-13"]);
  });

  it("shows the owner a new ad's preview, and keeps the proposal for the team", async () => {
    const o = await owner();
    const team = await teamCookie();
    const add = await t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: sampleFirstPlan("2026-12-19", "carousel") });
    expect(add.statusCode).toBe(201);
    const draft = add.json().entry;
    expect(draft.for_you[0].change.proposal).toMatchObject({ type: "ad", media: { format: "carousel" } });
    await t.app.inject({ method: "POST", url: `/v1/team/journal/${draft.id}/publish`, headers: { cookie: team } });

    const res = await t.app.inject({ method: "GET", url: "/v1/journal", headers: { cookie: o.cookie } });
    const action = res.json().entries[0].for_you[0];
    expect(action).toMatchObject({ kind: "new_ad", preview: { type: "ad_preview", cta_label: "Order now", media: { format: "carousel" } } });
    expect(action).not.toHaveProperty("change");
  });

  it("lets the team hold an entry, and replace a draft but not a published one", async () => {
    const o = await owner();
    const team = await teamCookie();
    const add = (body: object) => t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: body });
    const first = (await add(sampleDaily("2026-12-14"))).json().entry;
    const again = await add({ ...sampleDaily("2026-12-14"), title: "Second try" });
    expect(again.statusCode).toBe(201);
    const list = await t.app.inject({ method: "GET", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team } });
    expect(list.json().entries.map((e: { title: string }) => e.title)).toEqual(["Second try"]);

    const held = await t.app.inject({ method: "POST", url: `/v1/team/journal/${again.json().entry.id}/hold`, headers: { cookie: team } });
    expect(held.json().entry.status).toBe("held");
    const gone = await t.app.inject({ method: "POST", url: `/v1/team/journal/${first.id}/publish`, headers: { cookie: team } });
    expect(gone.statusCode).toBe(404);

    await t.app.inject({ method: "POST", url: `/v1/team/journal/${again.json().entry.id}/publish`, headers: { cookie: team } });
    const late = await add(sampleDaily("2026-12-14"));
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("entry_published");
  });

  it("refuses an entry that breaks the format", async () => {
    const o = await owner();
    const team = await teamCookie();
    const bad = { ...sampleDaily("2026-12-14"), blocks: [{ type: "chart_3d", data: [] }] };
    const res = await t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: bad });
    expect(res.statusCode).toBe(422);
    const tooMany = { ...sampleDaily("2026-12-14"), for_you: [...sampleDaily("x").for_you, ...sampleDaily("x").for_you] };
    const res2 = await t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: tooMany });
    expect(res2.statusCode).toBe(422);
    const empty = { ...sampleDaily("2026-12-14"), blocks: [{ type: "text", heading: "Only a heading" }] };
    const res3 = await t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: empty });
    expect(res3.statusCode).toBe(422);
    const noOwner = await t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, payload: sampleDaily("2026-12-14") });
    expect(noOwner.statusCode).toBe(401);
  });

  it("lets the owner approve or skip a suggestion once", async () => {
    const o = await owner();
    const team = await teamCookie();
    const entry = (await t.app.inject({ method: "POST", url: `/v1/team/companies/${o.user.id}/journal`, headers: { cookie: team }, payload: sampleDaily("2026-12-14") })).json().entry;
    const [photo, move] = entry.for_you;
    const answer = (id: string, decision: string, cookie = o.cookie) =>
      t.app.inject({ method: "POST", url: `/v1/journal/actions/${id}`, headers: { cookie }, payload: { decision } });

    // Not published yet: the owner can't see it, so can't answer it.
    expect((await answer(move.id, "approve")).statusCode).toBe(404);
    await t.app.inject({ method: "POST", url: `/v1/team/journal/${entry.id}/publish`, headers: { cookie: team } });

    const yes = await answer(move.id, "approve");
    expect(yes.statusCode).toBe(200);
    expect(yes.json().action).toMatchObject({ status: "approved", decided_at: "2026-12-16T12:00:00.000Z" });
    const twice = await answer(move.id, "skip");
    expect(twice.statusCode).toBe(409);
    expect(twice.json().error.code).toBe("already_decided");

    // An urgent one with no "Not now" can't be skipped.
    expect((await answer(photo.id, "skip")).json().error.code).toBe("cannot_skip");

    // Another owner can't answer it.
    const other = await owner("b@cafe.com");
    expect((await answer(photo.id, "approve", other.cookie)).statusCode).toBe(404);
  });
});

describe("journal to review", () => {
  it("lists every company's drafts, first plans with a waiting owner first, and holds with a note", async () => {
    const a = await owner("a@kitchen.com");
    const b = await owner("b@bakery.com");
    t.mem.setStep(b.user.id, "setting_up");
    const team = await teamCookie();
    const add = (userId: string, body: object) =>
      t.app.inject({ method: "POST", url: `/v1/team/companies/${userId}/journal`, headers: { cookie: team }, payload: body });
    const daily = (await add(a.user.id, sampleDaily("2026-12-18"))).json().entry;
    const first = (await add(b.user.id, { ...sampleDaily("2026-12-18"), kind: "first_plan" })).json().entry;

    let res = await t.app.inject({ method: "GET", url: "/v1/team/journal", headers: { cookie: team } });
    expect(res.json().entries.map((e: { id: string; owner_waiting: boolean }) => [e.id, e.owner_waiting])).toEqual([
      [first.id, true],
      [daily.id, false],
    ]);
    expect(res.json().entries[1].company).toEqual({ user_id: a.user.id, name: "Thrive Kitchen" });

    res = await t.app.inject({ method: "GET", url: `/v1/team/journal/${daily.id}`, headers: { cookie: team } });
    expect(res.json().entry).toMatchObject({ id: daily.id, status: "draft", hold_note: null });

    res = await t.app.inject({ method: "POST", url: `/v1/team/journal/${daily.id}/hold`, headers: { cookie: team }, payload: { note: "Order count is from last week" } });
    expect(res.json().entry).toMatchObject({ status: "held", hold_note: "Order count is from last week" });

    res = await t.app.inject({ method: "GET", url: "/v1/team/journal?status=held", headers: { cookie: team } });
    expect(res.json().entries.map((e: { id: string }) => e.id)).toEqual([daily.id]);
    res = await t.app.inject({ method: "GET", url: "/v1/team/journal", headers: { cookie: team } });
    expect(res.json().entries.map((e: { id: string }) => e.id)).toEqual([first.id]);

    // Publishing clears the note.
    res = await t.app.inject({ method: "POST", url: `/v1/team/journal/${daily.id}/publish`, headers: { cookie: team } });
    expect(res.json().entry).toMatchObject({ status: "published", hold_note: null });
    expect((await t.app.inject({ method: "GET", url: "/v1/team/journal" })).statusCode).toBe(401);
  });
});
