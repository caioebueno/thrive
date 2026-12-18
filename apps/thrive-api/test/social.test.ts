import { afterEach, describe, expect, it } from "vitest";
import {
  creditBudget,
  parseFacebookPosts,
  parseInstagramPosts,
  parseInstagramProfile,
  parseTikTokVideos,
  parseYouTubeVideos,
  ScrapeError,
  scrapeCreatorsSource,
  toDate,
} from "../src/lib/scrapeCreators.js";
import { captionsForSummary, socialAccountFromUrl, socialAssets, socialFacts, type SocialPost, type SocialProfile } from "../src/lib/social.js";
import { DEFAULT_SOCIAL_LIMITS, inlineSocialReadQueue, startingAccounts } from "../src/jobs/socialRead.worker.js";
import { cookieFrom, fakeSocialSource, TEAM_EMAIL, testApp, tokenFrom } from "./helpers.js";

let t: Awaited<ReturnType<typeof testApp>>;
afterEach(async () => {
  await t?.app.close();
});

const NOW = new Date("2026-12-16T12:00:00Z");
const DAY = 86_400_000;
const post = (over: Partial<SocialPost>): SocialPost => ({
  type: "photo", caption: "Fresh boxes today", url: "https://www.instagram.com/p/a/", mediaUrl: "https://cdn/a.jpg",
  at: new Date(NOW.getTime() - 5 * DAY), likes: 10, comments: 2, shares: null, views: null, ...over,
});

describe("social account links", () => {
  it("recognises accounts on every network and ignores posts and share links", () => {
    const cases: [string, string | null][] = [
      ["https://instagram.com/ThriveKitchen", "instagram:thrivekitchen"],
      ["www.instagram.com/thrivekitchen/?hl=en", "instagram:thrivekitchen"],
      ["https://www.instagram.com/p/Cx12/", null],
      ["https://www.facebook.com/thrivekitchen", "facebook:thrivekitchen"],
      ["https://m.facebook.com/profile.php?id=10009", "facebook:10009"],
      ["https://www.facebook.com/sharer/sharer.php?u=x", null],
      ["https://www.tiktok.com/@thrive.kitchen", "tiktok:thrive.kitchen"],
      ["https://www.tiktok.com/discover/food", null],
      ["https://www.youtube.com/@ThriveKitchen", "youtube:@thrivekitchen"],
      ["https://www.youtube.com/channel/UC123abc", "youtube:UC123abc"],
      ["https://youtube.com/watch?v=abc", null],
      ["https://www.linkedin.com/company/thrive-kitchen/", "linkedin:thrive-kitchen"],
      ["https://www.linkedin.com/in/someone", null],
      ["https://pinterest.com/thrivekitchen", "pinterest:thrivekitchen"],
      ["https://www.threads.net/@thrivekitchen", "threads:thrivekitchen"],
      ["https://twitter.com/thrivekitchen", "x:thrivekitchen"],
      ["https://x.com/intent/tweet", null],
      ["https://thrivekitchen.com/instagram", null],
      ["not a url at all", null],
    ];
    for (const [url, want] of cases) {
      const ref = socialAccountFromUrl(url);
      expect(ref ? `${ref.network}:${ref.handle}` : null, url).toBe(want);
    }
    expect(socialAccountFromUrl("https://m.facebook.com/profile.php?id=10009")?.url).toBe("https://www.facebook.com/profile.php?id=10009");
  });

  it("starts from confirmed places when the owner confirmed some, otherwise all", () => {
    const places = [
      { url: "https://instagram.com/thrive", confirmed: true, checked: true },
      { url: "https://tiktok.com/@other", confirmed: false, checked: false },
      { url: "https://thrive.com", confirmed: true, checked: true },
    ];
    expect(startingAccounts(places).map((r) => r.network)).toEqual(["instagram"]);
    expect(startingAccounts(places.map((p) => ({ ...p, confirmed: false }))).map((r) => r.network)).toEqual(["instagram", "tiktok"]);
  });
});

describe("ScrapeCreators answers", () => {
  it("reads an Instagram profile and posts, with types, counts and links", () => {
    const ref = socialAccountFromUrl("instagram.com/thrive")!;
    const p = parseInstagramProfile(
      { data: { user: { username: "thrive", full_name: "Thrive", biography: "Lunch boxes", category_name: "Caterer", external_url: "https://thrive.com",
        bio_links: [{ url: "https://tiktok.com/@thrive" }], edge_followed_by: { count: 1200 }, edge_owner_to_timeline_media: { count: 88 } } } },
      ref,
    )!;
    expect(p).toMatchObject({ name: "Thrive", bio: "Lunch boxes", category: "Caterer", followers: 1200, postsCount: 88 });
    expect(p.links).toEqual(["https://thrive.com", "https://tiktok.com/@thrive"]);
    const page = parseInstagramPosts({
      items: [
        { code: "A1", taken_at: 1765000000, media_type: 2, product_type: "clips", like_count: 50, comment_count: 4, play_count: 900, caption: { text: "Behind the scenes" } },
        { code: "B2", taken_at: 1764000000, media_type: 8, like_count: 20, comment_count: 1, caption: null, image_versions2: { candidates: [{ url: "https://cdn/b.jpg" }] } },
      ],
      next_max_id: "cursor-2",
      more_available: true,
    });
    expect(page.next).toBe("cursor-2");
    expect(page.posts.map((x) => [x.type, x.url, x.likes, x.views])).toEqual([
      ["reel", "https://www.instagram.com/reel/A1/", 50, 900],
      ["carousel", "https://www.instagram.com/p/B2/", 20, null],
    ]);
    expect(parseInstagramPosts({ items: [], next_max_id: "x", more_available: false }).next).toBeNull();
  });

  it("reads Facebook, TikTok and YouTube pages of posts", () => {
    const fb = parseFacebookPosts({ posts: [{ text: "Open late", url: "https://fb.com/1", publishTime: 1765000000, reactionCount: 7, commentCount: 1, videoViewCount: 300 }], cursor: "c2" });
    expect(fb.posts[0]).toMatchObject({ type: "video", likes: 7, views: 300 });
    expect(fb.next).toBe("c2");
    const tt = parseTikTokVideos({ aweme_list: [{ aweme_id: "99", desc: "New menu", create_time: 1765000000, statistics: { play_count: 5000, digg_count: 300, comment_count: 9, share_count: 12 } }], max_cursor: 1764, has_more: 0 }, "thrive");
    expect(tt.posts[0]).toMatchObject({ type: "video", url: "https://www.tiktok.com/@thrive/video/99", likes: 300, shares: 12, views: 5000 });
    expect(tt.next).toBeNull();
    const yt = parseYouTubeVideos({ videos: [{ id: "v1", title: "How we cook", publishedTime: "2 weeks ago", viewCountInt: 4000 }], continuationToken: "t2" }, NOW);
    expect(yt.posts[0]!.at.toISOString().slice(0, 10)).toBe("2026-12-02");
    expect(yt.posts[0]).toMatchObject({ url: "https://www.youtube.com/watch?v=v1", views: 4000 });
  });

  it("reads dates in every shape the networks use", () => {
    expect(toDate(1765000000)!.toISOString()).toBe("2025-12-06T05:46:40.000Z");
    expect(toDate(1765000000000)!.toISOString()).toBe("2025-12-06T05:46:40.000Z");
    expect(toDate("Wed Oct 10 20:19:24 +0000 2018")!.toISOString()).toBe("2018-10-10T20:19:24.000Z");
    expect(toDate("3 days ago", NOW)!.toISOString().slice(0, 10)).toBe("2026-12-13");
    expect(toDate("whenever")).toBeNull();
  });

  it("pages through posts until the cut-off date, counting credits", async () => {
    const calls: string[] = [];
    const day = (n: number) => Math.round((NOW.getTime() - n * DAY) / 1000);
    const pages: Record<string, unknown> = {
      "": { items: [{ code: "a", taken_at: day(1), like_count: 1 }, { code: "b", taken_at: day(40), like_count: 2 }], next_max_id: "p2", more_available: true, credits_charged: 1 },
      p2: { items: [{ code: "c", taken_at: day(200), like_count: 3 }], next_max_id: "p3", more_available: true },
      p3: { items: [{ code: "d", taken_at: day(900), like_count: 4 }], next_max_id: "p4", more_available: true },
    };
    const fake = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push(url.pathname);
      expect(new Headers(init?.headers).get("x-api-key")).toBe("key-1");
      const body = url.pathname.endsWith("/profile")
        ? { data: { user: { username: "thrive", edge_followed_by: { count: 10 } } } }
        : pages[url.searchParams.get("next_max_id") ?? ""];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const source = scrapeCreatorsSource("key-1", { fetch: fake, now: () => NOW });
    const budget = creditBudget(100);
    const res = await source.read(socialAccountFromUrl("instagram.com/thrive")!, { since: new Date(NOW.getTime() - 730 * DAY), maxPosts: 500, budget });
    expect(res!.profile.posts.map((p) => p.url)).toEqual(["https://www.instagram.com/p/a/", "https://www.instagram.com/p/b/", "https://www.instagram.com/p/c/"]);
    expect(calls).toEqual(["/v1/instagram/profile", "/v2/instagram/user/posts", "/v2/instagram/user/posts", "/v2/instagram/user/posts"]);
    expect(budget.used()).toBe(4);
    expect(res!.capped).toBe(false);

    const small = creditBudget(2);
    const capped = await source.read(socialAccountFromUrl("instagram.com/thrive")!, { since: new Date(0), maxPosts: 500, budget: small });
    expect(capped!.capped).toBe(true);
  });

  it("treats a missing account as not found and a bad key as fatal", async () => {
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    const ref = socialAccountFromUrl("instagram.com/gone")!;
    const opts = { since: new Date(0), maxPosts: 10, budget: creditBudget(10) };
    expect(await scrapeCreatorsSource("k", { fetch: answer(404, {}) }).read(ref, opts)).toBeNull();
    await expect(scrapeCreatorsSource("k", { fetch: answer(401, {}) }).read(ref, opts)).rejects.toMatchObject({ fatal: true });
  });
});

describe("social facts", () => {
  const profile = (over: Partial<SocialProfile>): SocialProfile => ({
    network: "instagram", handle: "thrive", url: "https://www.instagram.com/thrive", name: "Thrive", bio: "Lunch boxes in Newark",
    category: "Caterer", website: null, followers: 1000, postsCount: 40, links: [], posts: [], ...over,
  });

  it("lists accounts, followers, best posts, rhythm, engagement and formats", () => {
    const ig = profile({
      posts: [
        post({ type: "reel", likes: 300, comments: 20, views: 9000, url: "https://www.instagram.com/reel/r1/" }),
        post({ type: "reel", likes: 100, comments: 10, at: new Date(NOW.getTime() - 20 * DAY) }),
        post({ type: "photo", likes: 10, comments: 1, at: new Date(NOW.getTime() - 30 * DAY) }),
        post({ type: "photo", likes: 12, comments: 1, at: new Date(NOW.getTime() - 400 * DAY) }),
      ],
    });
    const fb = profile({ network: "facebook", handle: "thrivekitchen", url: "https://www.facebook.com/thrivekitchen", followers: null, bio: "Fresh lunch boxes, delivered.", posts: [] });
    const facts = Object.fromEntries(socialFacts([ig, fb], NOW).map((f) => [f.key, f]));
    expect(facts["social.accounts"]!.value).toEqual(["Instagram @thrive · https://www.instagram.com/thrive", "Facebook thrivekitchen · https://www.facebook.com/thrivekitchen"]);
    expect(facts["social.followers"]!.value).toEqual(["Instagram @thrive: 1,000 followers"]);
    expect(facts["social.handles"]!.value).toEqual(["@thrive"]);
    const top = facts["social.top_content"]!.value as string[];
    expect(top).toHaveLength(3);
    expect(top[0]).toContain("Instagram reel");
    expect(top[0]).toContain("300 likes, 20 comments, 9,000 views");
    expect(top[0]).toContain("https://www.instagram.com/reel/r1/");
    expect(facts["social.posting_rhythm"]!.value).toEqual(["Instagram @thrive: 0.2 posts a week over the last 90 days"]);
    expect(facts["social.engagement_rate"]!.value).toEqual(["Instagram @thrive: 14.70% (about 147 reactions a post)"]);
    expect(facts["social.formats"]!.value).toEqual(["Instagram @thrive: reel 215 avg (2 posts), photo 12 avg (2 posts)"]);
    // Facebook's own words win for the description.
    expect(facts["business.description"]).toMatchObject({ value: "Fresh lunch boxes, delivered.", sourceUrl: "https://www.facebook.com/thrivekitchen" });
    expect(facts["business.category"]).toMatchObject({ value: "Caterer" });
  });

  it("keeps the best media as links and the best captions for the summary", () => {
    const p = profile({ posts: [post({ likes: 1, mediaUrl: "https://cdn/1.jpg" }), post({ type: "reel", likes: 50, mediaUrl: "https://cdn/2.jpg", caption: "x".repeat(900) })] });
    expect(socialAssets([p]).map((a) => [a.kind, a.url])).toEqual([["video", "https://cdn/2.jpg"], ["photo", "https://cdn/1.jpg"]]);
    const caps = captionsForSummary([p]);
    expect(caps[0]!.text.length).toBe(500);
    expect(caps[0]!.reactions).toBe(52);
  });

  it("says nothing when there are no accounts", () => {
    expect(socialFacts([], NOW)).toEqual([]);
  });
});

async function owner() {
  await t.app.inject({ method: "POST", url: "/v1/auth/signup", payload: { email: "owner@business.com" } });
  const res = await t.app.inject({ method: "GET", url: `/v1/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  const userId = [...t.mem.users.keys()].at(-1)!;
  t.mem.setStep(userId, "business");
  return { cookie: cookieFrom(res.headers["set-cookie"]), userId };
}

async function teamCookie() {
  await t.app.inject({ method: "POST", url: "/v1/team/auth/login", payload: { email: TEAM_EMAIL } });
  const res = await t.app.inject({ method: "GET", url: `/v1/team/auth/verify?token=${tokenFrom(t.sent.at(-1)!.link)}` });
  return cookieFrom(res.headers["set-cookie"]);
}

const SITE = `<html><head><title>Thrive</title></head><body><h1>Thrive</h1><p>Lunch boxes.</p>
  <a href="https://instagram.com/thrive">Instagram</a></body></html>`;

describe("social read", () => {
  it("runs after a lookup, follows linked accounts, and saves facts, assets and accounts", async () => {
    t = await testApp();
    t.web.pages["https://thrive.com/"] = { html: SITE };
    t.social.profiles.set("instagram:thrive", {
      name: "Thrive", bio: "Lunch boxes", category: "Caterer", website: "https://thrive.com", followers: 1200, postsCount: 30,
      links: ["https://thrive.com", "https://www.tiktok.com/@thrive"],
      posts: Array.from({ length: 25 }, (_, i) => post({ url: `https://www.instagram.com/p/${i}/`, mediaUrl: `https://cdn/${i}.jpg`, likes: i, at: new Date(NOW.getTime() - i * 10 * DAY) })),
    });
    t.social.profiles.set("tiktok:thrive", {
      name: "Thrive", bio: null, category: null, website: null, followers: 300, postsCount: 2, links: [],
      posts: [post({ type: "video", url: "https://www.tiktok.com/@thrive/video/1", likes: 90, views: 2000 })],
    });
    const { cookie, userId } = await owner();
    await t.app.inject({ method: "POST", url: "/v1/business", payload: { name: "Thrive", presence: "thrive.com" }, headers: { cookie } });
    await t.idle();

    expect(t.socialReadIds).toHaveLength(1);
    const read = (await t.gather.store.getSocialRead(t.socialReadIds[0]!))!;
    // 24 months: posts older than about 730 days are left out (25 posts, 10 days apart: the last at 240 days is kept).
    expect(read).toMatchObject({ status: "done", trigger: "lookup", accounts: 2, posts: 26, stoppedBy: null });
    expect(read.credits).toBe(1 + 3 + 1 + 1);
    expect(t.social.reads).toEqual(["instagram:thrive", "tiktok:thrive"]);
    const b = (await t.biz.store.getBusiness(userId))!;
    const accounts = await t.gather.store.listSocialAccounts(b.id);
    expect(accounts.map((a) => [a.network, a.handle, a.foundFrom, a.status, a.postsRead])).toEqual([
      ["instagram", "thrive", "places", "read", 25],
      ["tiktok", "thrive", "linked from instagram @thrive", "read", 1],
    ]);
    const facts = (await t.gather.store.listFacts(b.id)).filter((f) => f.source === "social");
    expect(facts.map((f) => f.key)).toEqual(expect.arrayContaining(["social.accounts", "social.followers", "social.top_content", "social.posting_rhythm"]));
    const assets = (await t.gather.store.listAssets(b.id)).filter((a) => a.source === "social");
    expect(assets[0]).toMatchObject({ kind: "video", url: "https://cdn/a.jpg" });

    // The team screen shows the accounts and the run.
    const team = await teamCookie();
    const res = await t.app.inject({ method: "GET", url: `/v1/team/companies/${userId}`, headers: { cookie: team } });
    const body = res.json();
    expect(body.social_accounts).toHaveLength(2);
    expect(body.runs.find((r: { type: string }) => r.type === "social")).toMatchObject({ status: "done", accounts: 2, posts: 26, credits: 6 });
  });

  it("stops at the credit cap and marks the accounts left as skipped", async () => {
    t = await testApp();
    const { userId } = await owner();
    const b = await t.biz.store.saveBusiness(userId, { name: "Thrive", presence: "thrive.com", phone: null });
    await t.biz.store.addPlaces(b.id, null, [
      { kind: "social_profile", name: "Instagram", label: "@thrive", url: "https://instagram.com/thrive", confidence: "high", origin: "website" },
      { kind: "social_profile", name: "TikTok", label: "@thrive", url: "https://tiktok.com/@thrive", confidence: "high", origin: "website" },
    ]);
    const fake = fakeSocialSource();
    fake.state.profiles.set("instagram:thrive", {
      name: null, bio: null, category: null, website: null, followers: 10, postsCount: 100, links: [],
      posts: Array.from({ length: 100 }, (_, i) => post({ url: `https://www.instagram.com/p/${i}/`, at: new Date(NOW.getTime() - i * DAY) })),
    });
    const queue = inlineSocialReadQueue({ gather: t.gather.store, business: t.biz.store, source: fake.source, now: () => NOW, limits: { ...DEFAULT_SOCIAL_LIMITS, creditCap: 5 } });
    const r = await t.gather.store.createSocialRead(b.id, "team");
    await queue.enqueue(r.id);
    await queue.idle();
    const read = (await t.gather.store.getSocialRead(r.id))!;
    // The profile and 4 pages of 10 posts, then nothing left for TikTok.
    expect(read).toMatchObject({ status: "done", stoppedBy: "credit_cap", credits: 5, accounts: 1, posts: 40 });
    expect((await t.gather.store.listSocialAccounts(b.id)).map((a) => [a.network, a.status])).toEqual([["instagram", "read"], ["tiktok", "skipped"]]);
    expect(fake.state.reads).toEqual(["instagram:thrive"]);
  });

  it("is started again from the team screen, admin only", async () => {
    t = await testApp();
    const { userId } = await owner();
    const b = await t.biz.store.saveBusiness(userId, { name: "Thrive", presence: "thrive.com", phone: null });
    const team = await teamCookie();
    const res = await t.app.inject({ method: "POST", url: `/v1/team/companies/${userId}/read-social`, headers: { cookie: team } });
    expect(res.statusCode).toBe(202);
    await t.idle();
    expect(await t.gather.store.getSocialRead(res.json().social_read_id)).toMatchObject({ status: "done", trigger: "team", stoppedBy: "no_accounts", accounts: 0 });
    expect((await t.gather.store.listSocialReads(b.id, 10))).toHaveLength(1);
  });

  it("fails one account softly, and the whole read on a refused key", async () => {
    t = await testApp();
    const { userId } = await owner();
    const b = await t.biz.store.saveBusiness(userId, { name: "Thrive", presence: "thrive.com", phone: null });
    await t.biz.store.addPlaces(b.id, null, [
      { kind: "social_profile", name: "Instagram", label: "@thrive", url: "https://instagram.com/thrive", confidence: "high", origin: "website" },
      { kind: "social_profile", name: "TikTok", label: "@thrive", url: "https://tiktok.com/@thrive", confidence: "high", origin: "website" },
    ]);
    t.social.errors.set("instagram:thrive", new ScrapeError("boom", 500));
    t.social.profiles.set("tiktok:thrive", { name: null, bio: null, category: null, website: null, followers: 5, postsCount: 0, links: [], posts: [] });
    const r1 = await t.gather.store.createSocialRead(b.id, "team");
    await t.app.deps.socialReads.enqueue(r1.id);
    await t.idle();
    expect(await t.gather.store.getSocialRead(r1.id)).toMatchObject({ status: "done", accounts: 1 });
    expect((await t.gather.store.listSocialAccounts(b.id)).map((a) => a.status)).toEqual(["failed", "read"]);

    t.social.errors.set("instagram:thrive", new ScrapeError("no credits", 402));
    const r2 = await t.gather.store.createSocialRead(b.id, "team");
    await t.app.deps.socialReads.enqueue(r2.id);
    await t.idle();
    expect((await t.gather.store.getSocialRead(r2.id))!.error).toMatch(/^scraper_refused/);
  });
});
