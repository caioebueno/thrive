import { describe, expect, it } from "vitest";
import { dedupe, extractFromSite, mentionsBusiness, platformFor, siteLabel } from "../src/lib/channels.js";
import { costMicros, describe as describeInput, toCandidates } from "../src/lib/placeSearch.js";
import { normalizePresence } from "../src/lib/presence.js";
import { safeFetcher, BlockedUrlError } from "../src/lib/safeFetch.js";
import { usage } from "./helpers.js";

describe("normalizePresence", () => {
  it("sorts what owners type", () => {
    expect(normalizePresence("thrive.com")).toMatchObject({ type: "url", url: "https://thrive.com/", host: "thrive.com" });
    expect(normalizePresence("https://www.Thrive.com/order")).toMatchObject({ type: "url", host: "thrive.com" });
    expect(normalizePresence("@thrive.kitchen")).toEqual({ type: "handle", handle: "thrive.kitchen" });
    expect(normalizePresence("instagram.com/thrive")).toEqual({ type: "handle", handle: "thrive" });
    expect(normalizePresence("(973) 555-0142")).toMatchObject({ type: "phone", e164: "+19735550142" });
    expect(normalizePresence("+55 11 98765-4321")).toMatchObject({ type: "phone", e164: "+5511987654321" });
    expect(normalizePresence("we sell at the market")).toEqual({ type: "text", text: "we sell at the market" });
  });
});

describe("extractFromSite", () => {
  it("finds platform, phone, SMS and WhatsApp links, and keeps social profiles as leads", () => {
    const html = `<a href="https://order.toasttab.com/online/thrive">Order</a>
      <a href="sms:+19735550142?body=hi">Text</a><a href="https://api.whatsapp.com/send?phone=5511987654321">WA</a>
      <a href="https://www.opentable.com/r/thrive">Book</a><a href="https://facebook.com/thrive">FB</a>
      <a href="tel:123">bad</a><a href="mailto:a@b.com">mail</a>`;
    const { places, socials } = extractFromSite(html, "https://thrive.com/");
    expect(places.map((p) => `${p.kind}:${p.name}:${p.url ?? p.phone}`)).toEqual([
      "online_ordering:Toast:https://order.toasttab.com/online/thrive",
      "sms:Text messages:+19735550142",
      "whatsapp:WhatsApp:+5511987654321",
      "booking:OpenTable:https://www.opentable.com/r/thrive",
    ]);
    expect(socials).toEqual(["https://facebook.com/thrive"]);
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
  });

  it("puts the owner's hint and known places in the prompt", () => {
    const text = describeInput({
      name: "Ana Cakes",
      presence: "@anacakes",
      known: [{ kind: "phone", name: "Phone", phone: "+19735550199" }],
      socials: [],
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
