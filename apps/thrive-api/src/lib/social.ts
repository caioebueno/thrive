// A business's public social accounts: how we recognise them in links, what a read of one returns, and the
// facts and assets we keep from it. Only parsed values are stored: counts, short captions and links.
import type { AssetInput } from "./gather.js";
import type { FactInput } from "./facts.js";

export const SOCIAL_NETWORKS = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "pinterest", "threads", "x"] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

export const NETWORK_NAME: Record<SocialNetwork, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  threads: "Threads",
  x: "X",
};

export type SocialPostType = "photo" | "video" | "reel" | "carousel" | "text" | "link" | "pin";

export interface SocialPost {
  type: SocialPostType;
  caption: string | null;
  /** The post on the network. */
  url: string | null;
  /** The image, video or cover file, when given. Instagram and TikTok links expire after a while. */
  mediaUrl: string | null;
  at: Date;
  likes: number;
  comments: number;
  shares: number | null;
  views: number | null;
}

/** One account to read: the network and how the service finds it. */
export interface SocialAccountRef {
  network: SocialNetwork;
  /** Lowercase handle, or the company slug for LinkedIn, or the page slug/id for Facebook. */
  handle: string;
  url: string;
}

export interface SocialProfile extends SocialAccountRef {
  name: string | null;
  bio: string | null;
  category: string | null;
  website: string | null;
  followers: number | null;
  postsCount: number | null;
  /** Links the profile shows (bio links, website): other accounts of theirs may be among them. */
  links: string[];
  posts: SocialPost[];
}

const HOSTS: { network: SocialNetwork; re: RegExp }[] = [
  { network: "instagram", re: /(^|\.)instagram\.com$/ },
  { network: "facebook", re: /(^|\.)(facebook|fb)\.com$/ },
  { network: "tiktok", re: /(^|\.)tiktok\.com$/ },
  { network: "youtube", re: /(^|\.)youtube\.com$/ },
  { network: "linkedin", re: /(^|\.)linkedin\.com$/ },
  { network: "pinterest", re: /(^|\.)pinterest\.[a-z.]+$/ },
  { network: "threads", re: /(^|\.)threads\.(net|com)$/ },
  { network: "x", re: /(^|\.)(twitter|x)\.com$/ },
];

/** Paths that are a network's own pages, not an account. */
const NOT_ACCOUNTS =
  /^(p|reel|reels|tv|explore|stories|share|sharer|sharer\.php|watch|shorts|embed|search|hashtag|tag|pin|intent|home|login|signup|legal|privacy|about|help|policies|groups|events|marketplace|gaming|feed|results|playlist|i|settings|business|ads|status|dialog|plugins|l\.php|music|video|discover)$/i;

/** The social account a link points to, or null when it's a post, a share link or not a social network. */
export function socialAccountFromUrl(raw: string): SocialAccountRef | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile|web|[a-z]{2}(-[a-z]{2})?)\./, "");
  const net = HOSTS.find((h) => h.re.test(host))?.network;
  if (!net) return null;
  const parts = u.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  let handle: string | undefined;
  switch (net) {
    case "facebook": {
      if (/^profile\.php$/i.test(parts[0] ?? "")) handle = u.searchParams.get("id") ?? undefined;
      else if (parts[0] === "pages" && parts[2]) handle = parts[2];
      else if (parts[0] === "p" && parts[1]) handle = parts[1];
      else handle = parts[0];
      if (handle && !/^[\w.\-]{2,80}$/.test(handle)) handle = undefined;
      break;
    }
    case "tiktok":
      handle = parts[0]?.startsWith("@") ? parts[0].slice(1) : undefined;
      break;
    case "youtube":
      if (parts[0]?.startsWith("@")) handle = parts[0];
      else if ((parts[0] === "channel" || parts[0] === "c" || parts[0] === "user") && parts[1]) handle = parts[0] === "channel" ? parts[1] : `@${parts[1]}`;
      break;
    case "linkedin":
      handle = (parts[0] === "company" || parts[0] === "school") && parts[1] ? parts[1] : undefined;
      break;
    case "threads":
      handle = parts[0]?.startsWith("@") ? parts[0].slice(1) : undefined;
      break;
    default:
      handle = parts[0];
  }
  if (!handle || NOT_ACCOUNTS.test(handle.replace(/^@/, ""))) return null;
  if (net !== "facebook" && net !== "youtube" && !/^@?[\w.\-]{1,60}$/.test(handle)) return null;
  handle = net === "youtube" && !handle.startsWith("@") ? handle : handle.toLowerCase();
  const url = {
    instagram: `https://www.instagram.com/${handle}`,
    facebook: /^\d+$/.test(handle) ? `https://www.facebook.com/profile.php?id=${handle}` : `https://www.facebook.com/${handle}`,
    tiktok: `https://www.tiktok.com/@${handle}`,
    youtube: handle.startsWith("@") ? `https://www.youtube.com/${handle}` : `https://www.youtube.com/channel/${handle}`,
    linkedin: `https://www.linkedin.com/company/${handle}`,
    pinterest: `https://www.pinterest.com/${handle}`,
    threads: `https://www.threads.net/@${handle}`,
    x: `https://x.com/${handle}`,
  }[net];
  return { network: net, handle, url };
}

export const accountKey = (a: Pick<SocialAccountRef, "network" | "handle">) => `${a.network}:${a.handle.toLowerCase()}`;

const DAY = 86_400_000;
const TOP_POSTS = 8;
const ASSETS_KEPT = 30;

const count = (n: number) => new Intl.NumberFormat("en-US").format(n);
const label = (p: SocialAccountRef) => `${NETWORK_NAME[p.network]} ${p.network === "facebook" || p.network === "linkedin" ? p.handle : `@${p.handle.replace(/^@/, "")}`}`;
export const engagement = (p: SocialPost) => p.likes + p.comments + (p.shares ?? 0);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Facts from the accounts read: which accounts they have, followers, best posts, how often they post, engagement
 * and which formats do best. The words of the posts are summarised separately (themes).
 */
export function socialFacts(profiles: SocialProfile[], now: Date): FactInput[] {
  if (!profiles.length) return [];
  const out: FactInput[] = [];
  out.push({ key: "social.accounts", value: profiles.map((p) => `${label(p)} · ${p.url}`), confidence: "high" });

  const followers = profiles.filter((p) => p.followers !== null).map((p) => `${label(p)}: ${count(p.followers!)} followers`);
  if (followers.length) out.push({ key: "social.followers", value: followers, confidence: "high" });

  const handles = profiles.filter((p) => p.network !== "facebook" && p.network !== "linkedin").map((p) => `@${p.handle.replace(/^@/, "")}`);
  if (handles.length) out.push({ key: "social.handles", value: [...new Set(handles)], confidence: "high" });

  // The posts people reacted to most in the last year, across every account.
  const yearAgo = now.getTime() - 365 * DAY;
  const top = profiles
    .flatMap((p) => p.posts.filter((post) => post.at.getTime() >= yearAgo).map((post) => ({ p, post })))
    .filter(({ post }) => engagement(post) > 0 || (post.views ?? 0) > 0)
    .sort((a, b) => engagement(b.post) - engagement(a.post) || (b.post.views ?? 0) - (a.post.views ?? 0))
    .slice(0, TOP_POSTS)
    .map(({ p, post }) => {
      const counts = [`${count(post.likes)} likes`, `${count(post.comments)} comments`];
      if (post.shares) counts.push(`${count(post.shares)} shares`);
      if (post.views) counts.push(`${count(post.views)} views`);
      const caption = post.caption ? ` · “${clip(oneLine(post.caption), 90)}”` : "";
      const link = post.url ? ` · ${post.url}` : "";
      return `${NETWORK_NAME[p.network]} ${post.type}, ${post.at.toISOString().slice(0, 10)}: ${counts.join(", ")}${caption}${link}`;
    });
  if (top.length) out.push({ key: "social.top_content", value: top, confidence: "high" });

  // Posts a week over the last 90 days, and when they last posted.
  const since = now.getTime() - 90 * DAY;
  const rhythm = profiles
    .filter((p) => p.posts.length)
    .map((p) => {
      const recent = p.posts.filter((post) => post.at.getTime() >= since).length;
      const last = p.posts.reduce((m, x) => (x.at > m ? x.at : m), p.posts[0]!.at).toISOString().slice(0, 10);
      const perWeek = Math.round((recent / (90 / 7)) * 10) / 10;
      return recent ? `${label(p)}: ${perWeek} posts a week over the last 90 days` : `${label(p)}: no posts in the last 90 days (last on ${last})`;
    });
  if (rhythm.length) out.push({ key: "social.posting_rhythm", value: rhythm, confidence: "high" });

  // Reactions per post as a share of followers, over the last 90 days' posts (or the latest 12 when none).
  const rates = profiles
    .filter((p) => p.followers && p.posts.length)
    .map((p) => {
      const recent = p.posts.filter((post) => post.at.getTime() >= since);
      const sample = recent.length ? recent : [...p.posts].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 12);
      const avg = sample.reduce((t, x) => t + engagement(x), 0) / sample.length;
      return `${label(p)}: ${((avg / p.followers!) * 100).toFixed(2)}% (about ${count(Math.round(avg))} reactions a post)`;
    });
  if (rates.length) out.push({ key: "social.engagement_rate", value: rates, confidence: "medium" });

  // Which formats get the most reactions on average, per account.
  const formats = profiles
    .filter((p) => p.posts.length >= 3)
    .flatMap((p) => {
      const by = new Map<SocialPostType, { n: number; total: number }>();
      for (const x of p.posts) {
        const f = by.get(x.type) ?? { n: 0, total: 0 };
        f.n++;
        f.total += engagement(x);
        by.set(x.type, f);
      }
      const ranked = [...by.entries()].filter(([, f]) => f.n >= 2).sort((a, b) => b[1].total / b[1].n - a[1].total / a[1].n);
      if (!ranked.length) return [];
      return [`${label(p)}: ${ranked.map(([t, f]) => `${t} ${count(Math.round(f.total / f.n))} avg (${f.n} posts)`).join(", ")}`];
    });
  if (formats.length) out.push({ key: "social.formats", value: formats, confidence: "medium" });

  // What they say about themselves, as a second source beside the website.
  const withBio = profiles.find((p) => p.network === "facebook" && p.bio) ?? profiles.find((p) => p.network === "instagram" && p.bio) ?? profiles.find((p) => p.bio);
  if (withBio?.bio) out.push({ key: "business.description", value: clip(oneLine(withBio.bio), 300), confidence: "medium", sourceUrl: withBio.url });
  const withCategory = profiles.find((p) => p.category);
  if (withCategory?.category) out.push({ key: "business.category", value: withCategory.category, confidence: "medium", sourceUrl: withCategory.url });
  return out;
}

/** Photos and videos from their best posts, as links, with the post beside each (media links can expire). */
export function socialAssets(profiles: SocialProfile[]): AssetInput[] {
  const out: AssetInput[] = [];
  const posts = profiles.flatMap((p) => p.posts).filter((p) => p.mediaUrl).sort((a, b) => engagement(b) - engagement(a));
  for (const post of posts) {
    if (out.length >= ASSETS_KEPT) break;
    if (out.some((a) => a.url === post.mediaUrl)) continue;
    out.push({
      kind: post.type === "video" || post.type === "reel" ? "video" : "photo",
      url: post.mediaUrl!.slice(0, 1000),
      pageUrl: post.url?.slice(0, 1000) ?? null,
      description: post.caption ? clip(oneLine(post.caption), 120) : null,
    });
  }
  return out;
}

/** The captions to summarise, best posts first, cut so the whole stays small. */
export function captionsForSummary(profiles: SocialProfile[], max = 80): { network: SocialNetwork; type: SocialPostType; at: string; reactions: number; text: string }[] {
  return profiles
    .flatMap((p) => p.posts.filter((x) => x.caption).map((x) => ({ p, x })))
    .sort((a, b) => engagement(b.x) - engagement(a.x))
    .slice(0, max)
    .map(({ p, x }) => ({ network: p.network, type: x.type, at: x.at.toISOString().slice(0, 10), reactions: engagement(x), text: clip(oneLine(x.caption!), 500) }));
}
