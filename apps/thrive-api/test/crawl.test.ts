import { describe, expect, it } from "vitest";
import {
  absorbPage,
  cluesFromPage,
  DEFAULT_LIMITS,
  Frontier,
  matchesBusiness,
  newCrawl,
  newFacts,
  normalizeClue,
  readLinks,
  searchClues,
  seed,
} from "../src/lib/crawl.js";
import { initialChecks, runLookup } from "../src/jobs/lookup.worker.js";
import { fakeSearcher, fakeWeb, memoryBusinessStore } from "./helpers.js";

describe("Frontier", () => {
  it("keeps each clue once, however it is written", () => {
    const f = new Frontier();
    expect(f.add("url", "https://thrive.com/order/?utm_source=ig#top", null, true)).not.toBeNull();
    expect(f.add("url", "thrive.com/order", null, false)).toBeNull();
    expect(f.add("url", "https://www.instagram.com/Thrive.Kitchen/?hl=en", null, false)).not.toBeNull();
    expect(f.add("url", "instagram.com/thrive.kitchen", null, false)).toBeNull();
    expect(f.add("phone", "(973) 555-0142", null, false)).not.toBeNull();
    expect(f.add("phone", "+1 973 555 0142", null, false)).toBeNull();
    expect(f.add("handle", "@Thrive.Kitchen", null, false)).not.toBeNull();
    expect(f.add("handle", "thrive.kitchen", null, false)).toBeNull();
    expect(f.add("email", "mailto:Hello@Thrive.com?subject=hi", null, false)).not.toBeNull();
    expect(f.add("email", "hello@thrive.com", null, false)).toBeNull();
    expect(f.add("email", "logo@2x.png", null, false)).toBeNull();
    expect(f.add("phone", "123", null, false)).toBeNull();
  });

  it("gives the business's own clues first, then the nearest", () => {
    const f = new Frontier();
    const root = f.add("url", "https://thrive.com/", null, true)!;
    const far = f.add("url", "https://a.com/", f.add("url", "https://b.com/", root, false), false)!;
    f.add("url", "https://thrive.com/contact", root, true);
    f.add("url", "https://yelp.com/biz/thrive", null, false);
    expect(far.depth).toBe(2);
    expect(f.take(["url"], 10).map((c) => c.value)).toEqual([
      "https://thrive.com/",
      "https://thrive.com/contact",
      "https://yelp.com/biz/thrive",
      "https://b.com/",
      "https://a.com/",
    ]);
    expect(f.pending(["url"])).toBe(0);
  });

  it("leaves clues past the depth limit on the queue", () => {
    const f = new Frontier();
    let c = f.add("url", "https://a.com/0", null, true)!;
    for (let i = 1; i <= 4; i++) c = f.add("url", `https://a.com/${i}`, c, true)!;
    expect(f.take(["url"], 10, 3).map((x) => x.depth)).toEqual([0, 1, 2, 3]);
    expect(f.pending(["url"])).toBe(1);
  });

  it("normalises clues", () => {
    expect(normalizeClue("url", "HTTPS://Thrive.com/Menu/")).toBe("https://thrive.com/Menu");
    expect(normalizeClue("url", "https://www.tiktok.com/@ThriveKitchen?lang=en")).toBe("https://www.tiktok.com/@thrivekitchen");
    expect(normalizeClue("url", "javascript:alert(1)")).toBeNull();
    expect(normalizeClue("handle", "@a b")).toBeNull();
    expect(normalizeClue("email", "user@example.com")).toBeNull();
  });
});

describe("matchesBusiness", () => {
  const facts = newFacts("Thrive Kitchen");
  facts.phones.add("9735550142");
  facts.domains.add("thrivekitchen.com");
  facts.cities.add("montclair");

  it("needs the name and one more thing that is theirs", () => {
    expect(matchesBusiness("<h1>Thrive Kitchen</h1><p>(973) 555-0142</p>", "https://yelp.com/biz/a", facts)).toBe(true);
    expect(matchesBusiness("<h1>Thrive Kitchen</h1><a href='https://thrivekitchen.com'>site</a>", "https://x.com", facts)).toBe(true);
    expect(matchesBusiness("<h1>Thrive Kitchen</h1><p>Montclair, NJ</p>", "https://x.com", facts)).toBe(true);
  });

  it("turns away a business with the same name somewhere else", () => {
    expect(matchesBusiness("<h1>Thrive Kitchen</h1><p>Austin, TX · (512) 555-0100</p>", "https://yelp.com/biz/b", facts)).toBe(false);
    expect(matchesBusiness("<p>(973) 555-0142</p>", "https://x.com", facts)).toBe(false);
  });

  it("goes by the name alone when nothing else is known yet", () => {
    expect(matchesBusiness("<h1>Thrive Kitchen</h1>", "https://x.com", newFacts("Thrive Kitchen"))).toBe(true);
  });
});

describe("cluesFromPage", () => {
  it("finds emails, phones, other names and the address", () => {
    const html = `<meta property="og:site_name" content="Thrive Kitchen &amp; Bar">
      <a href="mailto:orders@thrivekitchen.com">Email</a><p>Write to hello@thrive.com</p>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"Restaurant","name":"Thrive Kitchen",
        "alternateName":"Thrive NJ","telephone":"+1 973 555 0142",
        "address":{"streetAddress":"1 Main St","addressLocality":"Montclair","addressRegion":"NJ"}}</script>`;
    const c = cluesFromPage(html, "https://thrivekitchen.com/");
    expect(c.emails).toEqual(["orders@thrivekitchen.com", "hello@thrive.com"]);
    expect(c.phones).toEqual(["+1 973 555 0142"]);
    expect(c.names).toEqual(["Thrive Kitchen & Bar", "Thrive Kitchen", "Thrive NJ"]);
    expect(c.addresses).toEqual(["1 Main St, Montclair, NJ"]);
    expect(c.cities).toEqual(["montclair"]);
  });
});

describe("readLinks", () => {
  it("follows the business's own pages and an email's domain, and skips a same-name business elsewhere", async () => {
    const web = fakeWeb({
      "https://thrivekitchen.com/": {
        html: `<h1>Thrive Kitchen</h1><a href="tel:+19735550142">Call</a><a href="mailto:hi@thrivecatering.com">Catering</a>
          <a href="/order">Order</a><a href="https://www.doordash.com/store/thrive-kitchen-1">DoorDash</a>`,
      },
      "https://thrivekitchen.com/order": { html: `<a href="https://order.toasttab.com/online/thrive">Order pickup</a>` },
      "https://thrivecatering.com/": { html: `<h1>Thrive Kitchen Catering</h1><a href="https://www.ezcater.com/brand/thrive">ezCater</a>` },
      "https://yelp.com/biz/thrive-kitchen-austin": { html: `<h1>Thrive Kitchen</h1><p>Austin · (512) 555-0100</p><a href="https://thriveaustin.com">site</a>` },
    });
    const state = newCrawl("Thrive Kitchen");
    seed(state, "url", "https://thrivekitchen.com/");
    await readLinks(state, web.fetchPage, DEFAULT_LIMITS, Date.now() + 10_000);
    state.frontier.add("url", "https://yelp.com/biz/thrive-kitchen-austin", null, false);
    await readLinks(state, web.fetchPage, DEFAULT_LIMITS, Date.now() + 10_000);

    expect(state.places.map((p) => `${p.name}:${p.confidence}`)).toEqual([
      "Your website:high",
      "Phone:high",
      "DoorDash:high",
      "Toast:high",
      "ezCater:high",
    ]);
    // DoorDash and Toast are linked from their own pages, so they're taken without loading them.
    expect(web.requested).toEqual([
      "https://thrivekitchen.com/",
      "https://thrivekitchen.com/order",
      "https://thrivecatering.com/",
      "https://yelp.com/biz/thrive-kitchen-austin",
    ]);
    expect(state.steps.find((s) => s.clue.includes("yelp"))).toMatchObject({ did: "skipped", why: "not_this_business" });
    expect(state.steps.find((s) => s.clue === "url:https://thrivecatering.com/")).toMatchObject({
      from: "email:hi@thrivecatering.com",
      found: ["ezCater"],
    });
    // The phone and emails are left for a search round.
    expect(searchClues(state, "Thrive Kitchen").lines).toEqual([
      "phone +19735550142 (find listings and WhatsApp with this number)",
      "email hi@thrivecatering.com",
    ]);
  });

  it("takes clues but not links from a directory page that matches them", async () => {
    const state = newCrawl("Brown Butter Bakes");
    state.facts.phones.add("9177650405");
    const from = { type: "name" as const, value: "search 1", from: null, owned: false, depth: 0 };
    const clue = state.frontier.visit("url", "https://www.weddingwire.com/biz/brown-butter-bakes/1", from, false)!;
    const step = { clue: "x", from: null, did: "read" as const };
    absorbPage(state, clue, step, {
      url: clue.value,
      status: 200,
      html: `<h1>Brown Butter Bakes</h1><p>(917) 765-0405</p><a href="mailto:hi@bbbakesnyc.com">Email</a>
        <a href="https://www.instagram.com/weddingwire">WeddingWire on Instagram</a>`,
    }, false);
    expect(state.places).toEqual([]);
    expect(searchClues(state, "Brown Butter Bakes").lines).toEqual(["email hi@bbbakesnyc.com"]);
  });

  it("stops at the page limit and at the time limit", async () => {
    const pages: Record<string, { html: string }> = {};
    const links = Array.from({ length: 6 }, (_, i) => `<a href="/contact-${i}">Contact</a>`).join("");
    pages["https://a.com/"] = { html: `<h1>A</h1>${links}` };
    for (let i = 0; i < 6; i++) pages[`https://a.com/contact-${i}`] = { html: "<p>hi</p>" };
    const web = fakeWeb(pages);

    const state = newCrawl("A");
    seed(state, "url", "https://a.com/");
    await readLinks(state, web.fetchPage, { ...DEFAULT_LIMITS, maxPages: 3 }, Date.now() + 10_000);
    expect(state.pagesRead).toBe(3);
    expect(state.stoppedBy).toBe("pages");

    const late = newCrawl("A");
    seed(late, "url", "https://a.com/");
    await readLinks(late, web.fetchPage, DEFAULT_LIMITS, Date.now() - 1);
    expect(late.pagesRead).toBe(0);
    expect(late.stoppedBy).toBe("time");
  });
});

describe("lookup stop conditions", () => {
  async function run(limits: Partial<typeof DEFAULT_LIMITS>) {
    const biz = memoryBusinessStore(() => new Date("2026-12-16T12:00:00Z"));
    const web = fakeWeb({ "https://thrivekitchen.com/": { html: `<h1>Thrive Kitchen</h1><a href="tel:+19735550142">Call</a>` } });
    const search = fakeSearcher();
    search.state.clues = [{ type: "name", value: "Thrive NJ" }];
    const b = await biz.store.saveBusiness("u1", { name: "Thrive Kitchen", presence: "thrivekitchen.com", phone: null });
    const l = await biz.store.createLookup(b.id, { query: "Thrive Kitchen", hint: null, attempt: 1, checks: initialChecks(true) });
    await runLookup({ store: biz.store, fetchPage: web.fetchPage, searcher: search.searcher, limits: { ...DEFAULT_LIMITS, ...limits } }, l.id);
    return { lookup: biz.lookups.get(l.id)!, inputs: search.state.inputs };
  }

  it("runs a follow-up round for the clues, then stops when no rounds are left", async () => {
    const { lookup, inputs } = await run({});
    expect(inputs.map((i) => i.follow ?? null)).toEqual([
      null,
      ["phone +19735550142 (find listings and WhatsApp with this number)", 'also known as "Thrive NJ"'],
    ]);
    expect(inputs[1]!.maxSearches).toBe(4);
    expect(lookup.crawl).toMatchObject({ stopped_by: null });
  });

  it("skips the follow-up round when it would go past the cost cap", async () => {
    const { lookup, inputs } = await run({ costCapMicros: 200_000 });
    expect(inputs).toHaveLength(1);
    expect(lookup).toMatchObject({ status: "done", crawl: { stopped_by: "cost" } });
  });

  it("leaves clues unsearched when only one round is allowed", async () => {
    const { lookup, inputs } = await run({ maxSearchRounds: 1 });
    expect(inputs).toHaveLength(1);
    expect(lookup.crawl).toMatchObject({ stopped_by: "search_rounds" });
  });
});
