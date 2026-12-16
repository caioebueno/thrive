import { describe, expect, it } from "vitest";
import { dedupe, extractFromSite, mentionsBusiness, platformFor, siteLabel, socialProfile } from "../src/lib/channels.js";
import { costMicros, describe as describeInput, toCandidates, toPages } from "../src/lib/placeSearch.js";
import { normalizePresence } from "../src/lib/presence.js";
import { safeFetcher, BlockedUrlError } from "../src/lib/safeFetch.js";
import { usage } from "./helpers.js";

describe("normalizePresence", () => {
  it("sorts what owners type", () => {
    expect(normalizePresence("thrive.com")).toMatchObject({ type: "url", url: "https://thrive.com/", host: "thrive.com" });
    expect(normalizePresence("https://www.Thrive.com/order")).toMatchObject({ type: "url", host: "thrive.com" });
    expect(normalizePresence("@thrive.kitchen")).toEqual({ type: "handle", handle: "thrive.kitchen" });
    expect(normalizePresence("instagram.com/thrive")).toEqual({
      type: "handle",
      handle: "thrive",
      network: "Instagram",
      url: "https://www.instagram.com/thrive",
    });
    expect(normalizePresence("https://www.tiktok.com/@ThriveKitchen?lang=en")).toMatchObject({ handle: "thrivekitchen", network: "TikTok" });
    expect(normalizePresence("(973) 555-0142")).toMatchObject({ type: "phone", e164: "+19735550142" });
    expect(normalizePresence("+55 11 98765-4321")).toMatchObject({ type: "phone", e164: "+5511987654321" });
    expect(normalizePresence("we sell at the market")).toEqual({ type: "text", text: "we sell at the market" });
  });
});

describe("extractFromSite", () => {
  it("finds platform, social, phone, SMS and WhatsApp links", () => {
    const html = `<a href="https://order.toasttab.com/online/thrive">Order</a>
      <a href="sms:+19735550142?body=hi">Text</a><a href="https://api.whatsapp.com/send?phone=5511987654321">WA</a>
      <a href="https://www.opentable.com/r/thrive">Book</a><a href="https://facebook.com/thrive">FB</a>
      <a href="https://www.instagram.com/thrive.kitchen/?hl=en">IG</a><a href="https://www.tiktok.com/@thrivekitchen">TT</a>
      <a href="https://x.com/thrive">X</a><a href="https://www.youtube.com/@thrive">YT</a>
      <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a><a href="https://www.instagram.com/p/Cx123/">post</a>
      <a href="tel:123">bad</a><a href="mailto:a@b.com">mail</a>`;
    const { places } = extractFromSite(html, "https://thrive.com/");
    expect(places.map((p) => `${p.kind}:${p.name}:${p.label}:${p.url ?? p.phone}`)).toEqual([
      "online_ordering:Toast:Online orders:https://order.toasttab.com/online/thrive",
      "sms:Text messages:Texts:+19735550142",
      "whatsapp:WhatsApp:Messages:+5511987654321",
      "booking:OpenTable:Bookings:https://www.opentable.com/r/thrive",
      "social_profile:Facebook:Messages:https://www.facebook.com/thrive",
      "social_profile:Instagram:Messages:https://www.instagram.com/thrive.kitchen",
      "social_profile:TikTok:Messages:https://www.tiktok.com/@thrivekitchen",
    ]);
    expect(places.every((p) => p.confidence === "high" && p.origin === "website")).toBe(true);
  });

  it("lists the site's order, booking and contact pages and its link-in-bio pages to read next", () => {
    const html = `<a href="/">Home</a><a href="/about">About</a><a href="/order-online">Order</a>
      <a href="https://thrive.com/contact#form">Contact</a><a href="/menu.pdf">Menu PDF</a>
      <a href="https://other.com/order">Elsewhere</a><a href="https://linktr.ee/thrivekitchen">Links</a>`;
    const { pages, bios } = extractFromSite(html, "https://thrive.com/");
    expect(pages).toEqual(["https://thrive.com/order-online", "https://thrive.com/contact"]);
    expect(bios).toEqual(["https://linktr.ee/thrivekitchen"]);
  });

  it("skips icons and other files linked in the page head", () => {
    const html = `<link rel="icon" href="https://shop.square.site/square.ico"><a href="https://shop.square.site/logo.png">Logo</a>
      <a href="https://shop.square.site/">Order</a>`;
    expect(extractFromSite(html, "https://thrive.com/").places.map((p) => p.url)).toEqual(["https://shop.square.site/"]);
  });

  it("skips gift card links, and phones on pages that list many locations", () => {
    const many = ["+12125550101", "+12125550102", "+12125550103", "+12125550104"].map((n) => `<a href="tel:${n}">${n}</a>`).join("");
    const { places } = extractFromSite(`${many}<a href="https://order.toasttab.com/egiftcards/thrive">Gift</a>`, "https://thrive.com/locations");
    expect(places).toEqual([]);
  });

  it("reads a link-in-bio page for its links without following its own pages", () => {
    const html = `<a href="https://linktr.ee/s/about">About Linktree</a>
      <a href="https://www.etsy.com/shop/thrivekitchen">Shop on Etsy</a><a href="https://wa.me/5511987654321">Order on WhatsApp</a>
      <a href="https://calendly.com/thrive/tasting">Book a tasting</a>`;
    const { places, pages, bios } = extractFromSite(html, "https://linktr.ee/thrivekitchen");
    expect(places.map((p) => p.name)).toEqual(["Etsy", "WhatsApp", "Calendly"]);
    expect(pages).toEqual([]);
    expect(bios).toEqual([]);
  });
});

describe("socialProfile", () => {
  it("reads Instagram, Facebook and TikTok profile links, not posts or share links", () => {
    expect(socialProfile("instagram.com/Thrive.Kitchen")).toEqual({
      name: "Instagram",
      handle: "thrive.kitchen",
      url: "https://www.instagram.com/Thrive.Kitchen",
    });
    expect(socialProfile("https://m.facebook.com/thrivekitchen/")).toMatchObject({ name: "Facebook", handle: "thrivekitchen" });
    expect(socialProfile("https://www.facebook.com/profile.php?id=1000123")).toMatchObject({ handle: "1000123" });
    expect(socialProfile("https://www.tiktok.com/@thrive")).toMatchObject({ name: "TikTok", url: "https://www.tiktok.com/@thrive" });
    expect(socialProfile("https://www.facebook.com/p/Lucali-100063/")).toMatchObject({ handle: "lucali-100063" });
    expect(socialProfile("https://www.facebook.com/p")).toBeNull();
    expect(socialProfile("https://www.tiktok.com/tag/food")).toBeNull();
    expect(socialProfile("https://www.instagram.com/reel/abc")).toBeNull();
    expect(socialProfile("https://linkedin.com/company/thrive")).toBeNull();
    expect(socialProfile("https://www.pinterest.com/thrive")).toBeNull();
  });
});

describe("dedupe", () => {
  it("keeps one row per place, the most confident", () => {
    const out = dedupe([
      { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://doordash.com/store/a?x=1", confidence: "low", origin: "search" },
      { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://www.doordash.com/store/a", confidence: "high", origin: "website" },
      { kind: "phone", name: "Phone", label: "Calls", phone: "+19735550142", confidence: "high", origin: "website" },
      { kind: "phone", name: "Phone", label: "Calls", phone: "+19735550142", confidence: "medium", origin: "search" },
    ]);
    expect(out.map((c) => `${c.kind}:${c.confidence}`)).toEqual(["delivery_app:high", "phone:high"]);
  });

  it("merges a store link with a language part or extra query", () => {
    const out = dedupe([
      { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://www.doordash.com/store/bbb-24861883/?event_type=autocomplete", confidence: "medium", origin: "search" },
      { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://www.doordash.com/en/store/bbb-24861883/", confidence: "medium", origin: "search" },
      { kind: "delivery_app", name: "DoorDash", label: "Delivery", url: "https://www.doordash.com/store/other-1/", confidence: "medium", origin: "search" },
    ]);
    expect(out).toHaveLength(2);
  });

  it("merges the same profile from the website, link-in-bio and search", () => {
    const out = dedupe([
      { kind: "social_profile", name: "Instagram", label: "Messages", url: "https://www.instagram.com/thrive.kitchen", confidence: "medium", origin: "search" },
      { kind: "social_profile", name: "Instagram", label: "Messages", url: "https://instagram.com/Thrive.Kitchen/?hl=en", confidence: "high", origin: "website" },
      { kind: "social_profile", name: "Instagram", label: "Messages", url: "https://m.instagram.com/thrive.kitchen", confidence: "low", origin: "search" },
      { kind: "social_profile", name: "Facebook", label: "Messages", url: "https://www.facebook.com/thrive.kitchen", confidence: "high", origin: "website" },
      { kind: "marketplace", name: "Etsy", label: "Shop", url: "https://www.etsy.com/shop/thrive?ref=linktree", confidence: "high", origin: "website" },
      { kind: "marketplace", name: "Etsy", label: "Shop", url: "https://etsy.com/shop/thrive", confidence: "medium", origin: "search" },
    ]);
    expect(out.map((c) => `${c.name}:${c.confidence}:${c.origin}`)).toEqual([
      "Instagram:high:website",
      "Facebook:high:website",
      "Etsy:high:website",
    ]);
  });
});

describe("helpers", () => {
  it("labels sites and platforms", () => {
    expect(siteLabel("<button>Book now</button>")).toBe("Bookings");
    expect(siteLabel("<p>Get a free quote</p>")).toBe("Quotes");
    expect(siteLabel("<p>About us</p>")).toBe("Website");
    expect(platformFor("https://www.etsy.com/shop/x")).toEqual({ kind: "marketplace", name: "Etsy" });
    expect(platformFor("https://example.com")).toBeNull();
  });

  it("matches the business name on a page", () => {
    expect(mentionsBusiness("<h1>Thrive Kitchen</h1>", "Thrive Kitchen")).toBe(true);
    expect(mentionsBusiness("<h1>THRIVE kitchen &amp; bar</h1>", "Thrive Kitchen")).toBe(true);
    expect(mentionsBusiness("<h1>Thrive Cafe</h1>", "Thrive Kitchen")).toBe(false);
    expect(mentionsBusiness("<h1>Katz&#x27;s Delicatessen</h1>", "Katz’s Delicatessen")).toBe(true);
    expect(mentionsBusiness("<div id=root></div>", "Katz's Delicatessen", "https://grubhub.com/restaurant/katzs-delicatessen-205/1")).toBe(true);
    expect(mentionsBusiness("<div id=root></div>", "Katz's Delicatessen", "https://grubhub.com/restaurant/katzs-pizza/1")).toBe(false);
  });
});

describe("placeSearch", () => {
  it("prices a lookup at list prices", () => {
    // 20k in at $4/M, 2k out at $20/M, 4 searches at $10/1000 = $0.08 + $0.04 + $0.04
    expect(costMicros(usage())).toBe(160_000);
    expect(costMicros(usage({ cache_read_input_tokens: 10_000, cache_creation_input_tokens: 1_000 }))).toBe(160_000 + 2_000 + 5_000);
  });

  it("drops malformed places from the model's report", () => {
    const out = toCandidates({
      places: [
        { kind: "delivery_app", name: "Uber Eats", label: "Delivery", url: "https://ubereats.com/x", phone: null, confidence: "high", evidence_url: null },
        { kind: "spaceship", name: "X", label: "Y", url: "https://x.com", phone: null, confidence: "high", evidence_url: null },
        { kind: "phone", name: "", label: "", url: null, phone: null, confidence: "medium", evidence_url: null },
        { kind: "whatsapp", name: "", label: "", url: null, phone: "+19735550142", confidence: "weird", evidence_url: null },
      ],
    });
    expect(out).toEqual([
      expect.objectContaining({ name: "Uber Eats", confidence: "high" }),
      expect.objectContaining({ kind: "whatsapp", name: "Messages", label: "Messages", confidence: "low" }),
    ]);
    expect(toCandidates("nope")).toEqual([]);
    expect(toPages({ pages: ["https://linktr.ee/x", "javascript:alert(1)", 4, "https://linktr.ee/x", "nope"] })).toEqual([
      "https://linktr.ee/x",
    ]);
  });

  it("puts the owner's hint and known places in the prompt", () => {
    const text = describeInput({
      name: "Ana Cakes",
      presence: "@anacakes",
      known: [{ kind: "phone", name: "Phone", phone: "+19735550199" }],
      hint: "farmers market",
    });
    expect(text).toContain("Business name: Ana Cakes");
    expect(text).toContain("- Phone (phone): +19735550199");
    expect(text).toContain('we missed these: "farmers market"');
  });
});

describe("safeFetcher", () => {
  it("refuses private and local addresses, including through redirects", async () => {
    const fetchPage = safeFetcher({
      fetch: (async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } })) as typeof fetch,
    });
    await expect(fetchPage("http://localhost:3001/v1/me")).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(fetchPage("http://10.0.0.5/")).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(fetchPage("http://169.254.169.254/latest")).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(fetchPage("http://[::1]/")).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(fetchPage("http://1.1.1.1:8080/")).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(fetchPage("http://1.1.1.1/")).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it("returns the page after redirects", async () => {
    let n = 0;
    const fetchPage = safeFetcher({
      fetch: (async () =>
        n++ === 0
          ? new Response(null, { status: 301, headers: { location: "https://1.1.1.1/home" } })
          : new Response("<h1>Hi</h1>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch,
    });
    expect(await fetchPage("https://1.0.0.1/")).toEqual({ url: "https://1.1.1.1/home", status: 200, html: "<h1>Hi</h1>" });
  });
});
