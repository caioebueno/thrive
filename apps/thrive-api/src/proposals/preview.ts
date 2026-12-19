import { AdPreviewBlock } from "../journal/entry.js";
import type { AdProposal } from "./schemas.js";

// Turns an Ad proposal into the ad_preview block the owner's journal draws: the ad as it will look, and in plain
// words who sees it, where a tap goes, what it costs and what we count.

export const CTA_LABEL: Record<AdProposal["call_to_action"], string> = {
  ORDER_NOW: "Order now",
  SHOP_NOW: "Shop now",
  BOOK_NOW: "Book now",
  CALL_NOW: "Call now",
  MESSAGE_PAGE: "Send message",
  WHATSAPP_MESSAGE: "Send WhatsApp message",
  GET_DIRECTIONS: "Get directions",
  GET_OFFER: "Get offer",
  LEARN_MORE: "Learn more",
  SIGN_UP: "Sign up",
  CONTACT_US: "Contact us",
};

const GOAL_TEXT: Record<AdProposal["goal"], string> = {
  sales: "Orders from the ad",
  calls: "Calls from the ad",
  messages: "Messages from the ad",
  sign_ups: "Sign-ups from the ad",
  visits: "Visits to your page from the ad",
};

const APP_NAME = { messenger: "Messenger", whatsapp: "WhatsApp", instagram: "Instagram" } as const;

export interface PreviewContext {
  /** The Facebook Page or Instagram account the ad runs as */
  pageName: string;
  pageImageUrl?: string | null;
  /** An asset's https url, or nothing when it's unknown */
  assetUrl: (assetId: string) => string | null | undefined;
  /** The business's weekly budget in the same currency, to say how this ad fits in it */
  weeklyBudgetCents?: number | null;
}

/** "$70", "$12.50", "R$ 70" in the currency's own style, from minor units. */
export function money(cents: number, currency: string): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(cents / 100);
}

const join = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

function siteParts(url: string): { domain: string; shown: string } {
  const u = new URL(url);
  const domain = u.hostname.replace(/^www\./, "");
  const path = u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "");
  return { domain, shown: `${domain}${path}` };
}

function https(url: string | null | undefined): string | undefined {
  return url && url.startsWith("https://") ? url : undefined;
}

export function adPreviewFromProposal(ad: AdProposal, ctx: PreviewContext): AdPreviewBlock {
  const url = (id: string | undefined) => (id ? https(ctx.assetUrl(id)) : undefined);
  const cta = CTA_LABEL[ad.call_to_action];
  const m = ad.media;

  const media: AdPreviewBlock["media"] =
    m.format === "image"
      ? { format: "image", main: { image_url: url(m.image.asset_id) }, ...(m.image.vertical_asset_id ? { vertical: { image_url: url(m.image.vertical_asset_id) } } : {}) }
      : m.format === "video"
        ? {
            format: "video",
            main: { image_url: url(m.video.thumbnail_asset_id), video: { video_url: url(m.video.asset_id) } },
            ...(m.video.vertical_asset_id ? { vertical: { image_url: url(m.video.thumbnail_asset_id), video: { video_url: url(m.video.vertical_asset_id) } } } : {}),
          }
        : m.format === "carousel"
          ? {
              format: "carousel",
              cards: m.cards.map((c) => ({
                ...(c.media.type === "video"
                  ? { image_url: url(c.media.thumbnail_asset_id), video: { video_url: url(c.media.asset_id) } }
                  : { image_url: url(c.media.asset_id) }),
                headline: c.headline,
                ...(c.description ? { description: c.description } : {}),
              })),
            }
          : {
              format: "collection",
              cover: m.cover.type === "video" ? { image_url: url(m.cover.thumbnail_asset_id), video: { video_url: url(m.cover.asset_id) } } : { image_url: url(m.cover.asset_id) },
              products: m.products.slice(0, 6).map((p) => ({ image_url: url(p.asset_id), name: p.name, ...(p.price ? { price: p.price } : {}) })),
              product_count: m.products.length,
            };

  const d = ad.destination;
  const site = d.type === "website" ? siteParts(d.url) : null;
  const tap =
    d.type === "website"
      ? `Your page opens: ${site!.shown}`
      : d.type === "call"
        ? `They call you at ${d.phone}`
        : `They message you on ${APP_NAME[d.app]}`;
  const tapLabel = m.format === "collection" ? "When they tap a product" : `When they tap ${cta}`;

  const perDay = Math.round(ad.weekly_budget_cents / 7);
  const budgetNote =
    ctx.weeklyBudgetCents && ctx.weeklyBudgetCents >= ad.weekly_budget_cents
      ? `We never spend more than this. It comes out of your ${money(ctx.weeklyBudgetCents, ad.currency)} weekly budget.`
      : "We never spend more than this.";

  const where = ad.placements.map((p) => ({ feed: "Feed", stories: "Stories", reels: "Reels" })[p]);

  return AdPreviewBlock.parse({
    type: "ad_preview",
    page_name: ctx.pageName,
    ...(https(ctx.pageImageUrl) ? { page_image_url: ctx.pageImageUrl } : {}),
    primary_text: ad.primary_text,
    headline: ad.headline,
    ...(ad.description ? { description: ad.description } : {}),
    cta_label: cta,
    ...(site ? { domain: site.domain } : {}),
    media,
    placements: ad.placements,
    details: [
      { label: "Who sees it", value: `${ad.audience.summary}, ages ${ad.audience.age_min} to ${ad.audience.age_max}${ad.audience.age_max === 65 ? "+" : ""}`.slice(0, 120) },
      { label: tapLabel, value: tap.slice(0, 120) },
      { label: "Each week", value: `${money(ad.weekly_budget_cents, ad.currency)}, about ${money(perDay, ad.currency)} a day`, note: budgetNote },
      { label: "What we'll count", value: GOAL_TEXT[ad.goal] },
      { label: "Shows in", value: `${join(where)} on Instagram and Facebook` },
    ],
    why: ad.why,
    note: "Meta checks every new ad first. It usually starts within a day, and you can pause it any time.",
  });
}
