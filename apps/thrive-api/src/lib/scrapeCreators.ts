// Reads public social profiles and their posts through ScrapeCreators (https://scrapecreators.com), a paid API
// that returns logged-out public data. One request costs one credit. We never log in, never read people who comment,
// and keep only parsed values: counts, captions, dates and links.
import type { SocialAccountRef, SocialNetwork, SocialPost, SocialPostType, SocialProfile } from "./social.js";

const BASE = "https://api.scrapecreators.com";
const TIMEOUT_MS = 30_000;

export class ScrapeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
  get notFound() {
    return this.status === 404;
  }
  /** Out of credits or a bad key: no point reading the next account. */
  get fatal() {
    return this.status === 401 || this.status === 402 || this.status === 403;
  }
}

/** Credits left for one read. Every request takes from it. */
export interface CreditBudget {
  left(): number;
  spend(n: number): void;
}

export function creditBudget(cap: number): CreditBudget & { used(): number } {
  let used = 0;
  return { left: () => cap - used, spend: (n) => void (used += n), used: () => used };
}

export interface ReadOptions {
  /** Posts older than this aren't read. */
  since: Date;
  maxPosts: number;
  budget: CreditBudget;
}

export interface ReadResult {
  profile: SocialProfile;
  /** True when the credit budget ran out before every post was read. */
  capped: boolean;
}

/** Reads one public account. Null when the network says it doesn't exist. */
export interface SocialSource {
  read(ref: SocialAccountRef, opts: ReadOptions): Promise<ReadResult | null>;
}

type Json = Record<string, unknown>;
type Fetch = typeof fetch;

// ---- small readers for untyped JSON ----

export function get(o: unknown, path: string): unknown {
  let cur: unknown = o;
  for (const k of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = Array.isArray(cur) && /^\d+$/.test(k) ? cur[Number(k)] : (cur as Json)[k];
  }
  return cur;
}
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/[,\s]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const first = (o: unknown, ...paths: string[]) => {
  for (const p of paths) {
    const v = get(o, p);
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
};
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Json[]) : []);
const int = (v: unknown) => Math.max(0, Math.round(num(v) ?? 0));
const optInt = (v: unknown) => {
  const n = num(v);
  return n === null ? null : Math.max(0, Math.round(n));
};

/** A date from unix seconds or milliseconds, an ISO or other date string, or "3 weeks ago". */
export function toDate(v: unknown, now = new Date()): Date | null {
  const n = num(v);
  if (n !== null && typeof v !== "string") return new Date(n > 1e12 ? n : n * 1000);
  if (typeof v === "string") {
    if (/^\d{9,13}$/.test(v.trim())) return toDate(Number(v.trim()), now);
    const rel = /(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i.exec(v);
    if (rel) {
      const unit = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2_592_000, year: 31_536_000 }[rel[2]!.toLowerCase()]!;
      return new Date(now.getTime() - Number(rel[1]) * unit * 1000);
    }
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

const links = (...vals: unknown[]) => {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) out.add(v.trim().slice(0, 500));
    else if (v && typeof v === "object") for (const k of ["url", "link", "href"]) if (typeof (v as Json)[k] === "string") add((v as Json)[k]);
  };
  for (const v of vals) (Array.isArray(v) ? v : [v]).forEach(add);
  return [...out];
};

function profileBase(ref: SocialAccountRef, p: Partial<SocialProfile>): SocialProfile {
  return {
    ...ref,
    name: p.name ?? null,
    bio: p.bio ? p.bio.slice(0, 1000) : null,
    category: p.category ?? null,
    website: p.website ?? null,
    followers: p.followers ?? null,
    postsCount: p.postsCount ?? null,
    links: p.links ?? [],
    posts: [],
  };
}

const caption = (v: unknown) => {
  const s = str(v);
  return s ? s.slice(0, 2200) : null;
};

// ---- per network: profile and one page of posts ----

export interface PostsPage {
  posts: SocialPost[];
  next: string | null;
}

export function parseInstagramProfile(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const u = first(j, "data.user", "user", "data") as Json | undefined;
  if (!u || !first(u, "username", "id")) return null;
  return profileBase(ref, {
    name: str(u.full_name),
    bio: str(u.biography),
    category: str(first(u, "category_name", "business_category_name")),
    website: str(u.external_url),
    followers: optInt(get(u, "edge_followed_by.count") ?? u.follower_count),
    postsCount: optInt(get(u, "edge_owner_to_timeline_media.count") ?? u.media_count),
    links: links(u.external_url, u.bio_links),
  });
}

export function parseInstagramPosts(j: unknown): PostsPage {
  const items = arr(first(j, "items", "data.items", "posts"));
  const posts = items.flatMap((it): SocialPost[] => {
    const node = (it.node as Json | undefined) ?? it;
    const at = toDate(node.taken_at);
    if (!at) return [];
    const mt = num(node.media_type);
    const type: SocialPostType = node.product_type === "clips" ? "reel" : mt === 8 ? "carousel" : mt === 2 ? "video" : "photo";
    const code = str(node.code);
    return [
      {
        type,
        caption: caption(get(node, "caption.text") ?? node.caption),
        url: str(node.url) ?? (code ? `https://www.instagram.com/${type === "reel" ? "reel" : "p"}/${code}/` : null),
        mediaUrl: str(first(node, "image_versions2.candidates.0.url", "carousel_media.0.image_versions2.candidates.0.url", "display_uri", "thumbnail_url")),
        at,
        likes: int(node.like_count),
        comments: int(node.comment_count),
        shares: optInt(node.reshare_count),
        views: optInt(first(node, "play_count", "ig_play_count", "view_count")),
      },
    ];
  });
  const more = first(j, "more_available", "data.more_available");
  const next = str(first(j, "next_max_id", "data.next_max_id", "pagination_token"));
  return { posts, next: more === false ? null : next };
}

export function parseFacebookProfile(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const p = (first(j, "data") as Json | undefined) ?? (j as Json);
  if (!p || !first(p, "name", "id", "url")) return null;
  return profileBase(ref, {
    name: str(p.name),
    bio: str(first(p, "pageIntro", "intro", "about", "description")),
    category: str(p.category),
    website: str(p.website),
    followers: optInt(first(p, "followerCount", "followers")),
    postsCount: null,
    links: links(p.website, p.links),
  });
}

export function parseFacebookPosts(j: unknown): PostsPage {
  const posts = arr(first(j, "posts", "data.posts")).flatMap((p): SocialPost[] => {
    const at = toDate(first(p, "publishTime", "creation_time", "timestamp"));
    if (!at) return [];
    const video = Boolean(p.videoDetails) || num(p.videoViewCount) !== null;
    return [
      {
        type: video ? "video" : first(p, "image", "images.0", "media.0") ? "photo" : "text",
        caption: caption(p.text),
        url: str(first(p, "url", "permalink")),
        mediaUrl: str(first(p, "videoDetails.thumbnailUrl", "image.uri", "image", "images.0.uri", "images.0")),
        at,
        likes: int(first(p, "reactionCount", "reactions", "likeCount")),
        comments: int(p.commentCount),
        shares: optInt(p.shareCount),
        views: optInt(p.videoViewCount),
      },
    ];
  });
  return { posts, next: str(first(j, "cursor", "data.cursor")) };
}

export function parseTikTokProfile(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const u = (first(j, "user", "userInfo.user", "data.user") as Json | undefined) ?? undefined;
  if (!u) return null;
  const stats = (first(j, "stats", "statsV2", "userInfo.stats", "data.stats") as Json | undefined) ?? {};
  return profileBase(ref, {
    name: str(u.nickname),
    bio: str(u.signature),
    category: str(get(u, "commerceUserInfo.category")),
    website: str(get(u, "bioLink.link")),
    followers: optInt(stats.followerCount),
    postsCount: optInt(stats.videoCount),
    links: links(get(u, "bioLink.link")),
  });
}

export function parseTikTokVideos(j: unknown, handle: string): PostsPage {
  const posts = arr(first(j, "aweme_list", "videos", "data.aweme_list")).flatMap((v): SocialPost[] => {
    const at = toDate(first(v, "create_time", "createTime"));
    if (!at) return [];
    const id = str(first(v, "aweme_id", "id"));
    const s = (first(v, "statistics", "stats") as Json | undefined) ?? {};
    const isPhotos = Boolean(v.image_post_info);
    return [
      {
        type: isPhotos ? "carousel" : "video",
        caption: caption(first(v, "desc", "description")),
        url: str(v.url) ?? (id ? `https://www.tiktok.com/@${handle}/video/${id}` : null),
        mediaUrl: str(first(v, "video.cover.url_list.0", "video.origin_cover.url_list.0", "video.cover")),
        at,
        likes: int(first(s, "digg_count", "diggCount")),
        comments: int(first(s, "comment_count", "commentCount")),
        shares: optInt(first(s, "share_count", "shareCount")),
        views: optInt(first(s, "play_count", "playCount")),
      },
    ];
  });
  const more = first(j, "has_more", "hasMore");
  const cursor = first(j, "max_cursor", "cursor");
  return { posts, next: more === false || more === 0 || cursor === undefined ? null : String(cursor) };
}

export function parseYouTubeChannel(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const c = (first(j, "data") as Json | undefined) ?? (j as Json);
  if (!c || !first(c, "name", "channelId", "channel")) return null;
  const videos = num(String(c.videoCountText ?? "").replace(/[^\d]/g, ""));
  return profileBase(ref, {
    name: str(c.name),
    bio: str(c.description),
    website: null,
    followers: optInt(first(c, "subscriberCount", "subscribers")),
    postsCount: videos || null,
    links: links(c.links),
  });
}

export function parseYouTubeVideos(j: unknown, now: Date): PostsPage {
  const posts = arr(first(j, "videos", "data.videos")).flatMap((v): SocialPost[] => {
    const at = toDate(first(v, "publishDate", "publishedTime", "publishedTimeText"), now);
    if (!at) return [];
    const id = str(v.id);
    const short = String(v.url ?? "").includes("/shorts/") || v.type === "short";
    return [
      {
        type: short ? "reel" : "video",
        caption: caption([str(v.title), str(v.description)].filter(Boolean).join(" — ")),
        url: str(v.url) ?? (id ? `https://www.youtube.com/watch?v=${id}` : null),
        mediaUrl: str(first(v, "thumbnail", "thumbnails.0.url")),
        at,
        likes: int(v.likeCount),
        comments: int(v.commentCount),
        shares: null,
        views: optInt(first(v, "viewCountInt", "viewCount")),
      },
    ];
  });
  return { posts, next: str(first(j, "continuationToken", "data.continuationToken")) };
}

export function parseLinkedInCompany(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const c = (first(j, "data") as Json | undefined) ?? (j as Json);
  if (!c || !first(c, "name", "id")) return null;
  const profile = profileBase(ref, {
    name: str(c.name),
    bio: str(first(c, "description", "about", "slogan")),
    category: str(c.industry),
    website: str(c.website),
    followers: optInt(first(c, "followerCount", "followers")),
    links: links(c.website),
  });
  profile.posts = arr(c.posts).flatMap((p): SocialPost[] => {
    const at = toDate(first(p, "datePublished", "date", "postedAt"));
    if (!at) return [];
    return [
      {
        type: first(p, "image", "images.0") ? "photo" : "text",
        caption: caption(p.text),
        url: str(p.url),
        mediaUrl: str(first(p, "image", "images.0")),
        at,
        likes: int(first(p, "likeCount", "reactionCount", "likes")),
        comments: int(first(p, "commentCount", "comments")),
        shares: null,
        views: null,
      },
    ];
  });
  return profile;
}

export function parsePinterestProfile(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const u = (first(j, "user", "data.user", "data") as Json | undefined) ?? (j as Json);
  if (!u || !first(u, "username", "full_name", "id")) return null;
  return profileBase(ref, {
    name: str(first(u, "full_name", "name")),
    bio: str(first(u, "about", "description", "bio")),
    website: str(first(u, "website_url", "website", "domain_url")),
    followers: optInt(first(u, "follower_count", "followers")),
    postsCount: optInt(u.pin_count),
    links: links(first(u, "website_url", "website", "domain_url")),
  });
}

export function parsePinterestPins(j: unknown): PostsPage {
  const posts = arr(first(j, "pins", "data.pins", "data", "items")).flatMap((p): SocialPost[] => {
    const at = toDate(first(p, "created_at", "createdAt"));
    if (!at) return [];
    const id = str(p.id);
    return [
      {
        type: "pin",
        caption: caption([str(p.title), str(p.description)].filter(Boolean).join(" — ")),
        url: str(p.url) ?? (id ? `https://www.pinterest.com/pin/${id}/` : null),
        mediaUrl: str(first(p, "images.orig.url", "images.736x.url", "image")),
        at,
        likes: int(first(p, "aggregated_pin_data.aggregated_stats.saves", "save_count", "repin_count")),
        comments: int(p.comment_count),
        shares: null,
        views: null,
      },
    ];
  });
  return { posts, next: str(first(j, "cursor", "bookmark", "data.cursor")) };
}

export function parseThreadsProfile(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const u = (first(j, "user", "data.user", "data") as Json | undefined) ?? (j as Json);
  if (!u || !first(u, "username", "full_name", "id")) return null;
  return profileBase(ref, {
    name: str(u.full_name),
    bio: str(u.biography),
    followers: optInt(u.follower_count),
    links: links(u.bio_links, u.external_url),
  });
}

export function parseThreadsPosts(j: unknown): PostsPage {
  const posts = arr(first(j, "posts", "data.posts", "threads")).flatMap((p): SocialPost[] => {
    const at = toDate(p.taken_at);
    if (!at) return [];
    const code = str(p.code);
    const image = str(get(p, "image_versions2.candidates.0.url"));
    return [
      {
        type: image ? "photo" : "text",
        caption: caption(get(p, "caption.text") ?? p.caption),
        url: str(p.url) ?? (code ? `https://www.threads.net/post/${code}` : null),
        mediaUrl: image,
        at,
        likes: int(p.like_count),
        comments: int(get(p, "text_post_app_info.direct_reply_count")),
        shares: optInt(get(p, "text_post_app_info.repost_count")),
        views: null,
      },
    ];
  });
  return { posts, next: null };
}

export function parseXProfile(j: unknown, ref: SocialAccountRef): SocialProfile | null {
  const u = (first(j, "data.user.result", "user.result", "data", "user") as Json | undefined) ?? (j as Json);
  if (!u) return null;
  const legacy = (u.legacy as Json | undefined) ?? u;
  if (!first(legacy, "screen_name", "name", "description")) return null;
  return profileBase(ref, {
    name: str(legacy.name),
    bio: str(legacy.description),
    website: str(get(legacy, "entities.url.urls.0.expanded_url")),
    followers: optInt(first(legacy, "followers_count", "followersCount")),
    postsCount: optInt(legacy.statuses_count),
    links: links(get(legacy, "entities.url.urls.0.expanded_url")),
  });
}

export function parseXTweets(j: unknown, handle: string): PostsPage {
  const posts = arr(first(j, "tweets", "data.tweets")).flatMap((t): SocialPost[] => {
    const l = (t.legacy as Json | undefined) ?? t;
    const at = toDate(first(l, "created_at", "createdAt"));
    if (!at) return [];
    const id = str(first(t, "rest_id", "id_str", "id"));
    const media = get(l, "extended_entities.media.0") as Json | undefined;
    return [
      {
        type: media ? (media.type === "photo" ? "photo" : "video") : "text",
        caption: caption(first(l, "full_text", "text")),
        url: str(t.url) ?? (id ? `https://x.com/${handle}/status/${id}` : null),
        mediaUrl: media ? str(media.media_url_https) : null,
        at,
        likes: int(first(l, "favorite_count", "likeCount")),
        comments: int(first(l, "reply_count", "replyCount")),
        shares: optInt(first(l, "retweet_count", "retweetCount")),
        views: optInt(first(t, "views.count", "viewCount")),
      },
    ];
  });
  return { posts, next: null };
}

// ---- the client ----

interface Endpoints {
  profile: (ref: SocialAccountRef) => [string, Record<string, string>];
  /** Null when the profile answer already holds the posts, or the network gives no feed. */
  posts: ((ref: SocialAccountRef, cursor: string | null) => [string, Record<string, string>]) | null;
  parseProfile: (j: unknown, ref: SocialAccountRef) => SocialProfile | null;
  parsePosts: ((j: unknown, ref: SocialAccountRef, now: Date) => PostsPage) | null;
}

const plain = (h: string) => h.replace(/^@/, "");
const ytId = (ref: SocialAccountRef): Record<string, string> =>
  ref.handle.startsWith("@") ? { handle: plain(ref.handle) } : { channelId: ref.handle };

const ENDPOINTS: Record<SocialNetwork, Endpoints> = {
  instagram: {
    profile: (r) => ["/v1/instagram/profile", { handle: r.handle }],
    posts: (r, c) => ["/v2/instagram/user/posts", { handle: r.handle, ...(c ? { next_max_id: c } : {}) }],
    parseProfile: parseInstagramProfile,
    parsePosts: (j) => parseInstagramPosts(j),
  },
  facebook: {
    profile: (r) => ["/v1/facebook/profile", { url: r.url }],
    posts: (r, c) => ["/v1/facebook/profile/posts", { url: r.url, ...(c ? { cursor: c } : {}) }],
    parseProfile: parseFacebookProfile,
    parsePosts: (j) => parseFacebookPosts(j),
  },
  tiktok: {
    profile: (r) => ["/v1/tiktok/profile", { handle: r.handle }],
    posts: (r, c) => ["/v3/tiktok/profile/videos", { handle: r.handle, sort_by: "latest", ...(c ? { max_cursor: c } : {}) }],
    parseProfile: parseTikTokProfile,
    parsePosts: (j, r) => parseTikTokVideos(j, r.handle),
  },
  youtube: {
    profile: (r) => ["/v1/youtube/channel", ytId(r)],
    posts: (r, c) => ["/v1/youtube/channel-videos", { ...ytId(r), sort: "latest", ...(c ? { continuationToken: c } : {}) }],
    parseProfile: parseYouTubeChannel,
    parsePosts: (j, _r, now) => parseYouTubeVideos(j, now),
  },
  linkedin: {
    profile: (r) => ["/v1/linkedin/company", { url: r.url }],
    posts: null,
    parseProfile: parseLinkedInCompany,
    parsePosts: null,
  },
  pinterest: {
    profile: (r) => ["/v1/pinterest/profile", { handle: r.handle }],
    posts: (r, c) => ["/v1/pinterest/user/pins", { handle: r.handle, ...(c ? { cursor: c } : {}) }],
    parseProfile: parsePinterestProfile,
    parsePosts: (j) => parsePinterestPins(j),
  },
  threads: {
    profile: (r) => ["/v1/threads/profile", { handle: r.handle }],
    posts: (r) => ["/v1/threads/user/posts", { handle: r.handle }],
    parseProfile: parseThreadsProfile,
    parsePosts: (j) => parseThreadsPosts(j),
  },
  x: {
    profile: (r) => ["/v1/twitter/profile", { handle: r.handle }],
    posts: (r) => ["/v1/twitter/user-tweets", { handle: r.handle }],
    parseProfile: parseXProfile,
    parsePosts: (j, r) => parseXTweets(j, r.handle),
  },
};

/** Most pages read from one account, whatever the dates say. */
const MAX_PAGES = 60;

export function scrapeCreatorsSource(apiKey: string, opts: { fetch?: Fetch; now?: () => Date } = {}): SocialSource {
  const doFetch = opts.fetch ?? fetch;

  async function call(path: string, params: Record<string, string>, budget: CreditBudget): Promise<unknown> {
    const url = `${BASE}${path}?${new URLSearchParams(params)}`;
    for (let attempt = 0; ; attempt++) {
      const res = await doFetch(url, { headers: { "x-api-key": apiKey, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const body = (await res.json().catch(() => null)) as Json | null;
      budget.spend(num(body?.credits_charged) ?? (res.ok ? 1 : 0));
      if (!res.ok) throw new ScrapeError(`${path} answered ${res.status}`, res.status);
      if (body && body.success === false) {
        const msg = String(body.message ?? body.error ?? "");
        throw new ScrapeError(`${path}: ${msg.slice(0, 120)}`, /not.?found|doesn.?t exist|private/i.test(msg) ? 404 : 422);
      }
      return body;
    }
  }

  return {
    async read(ref, { since, maxPosts, budget }) {
      const now = opts.now?.() ?? new Date();
      const ep = ENDPOINTS[ref.network];
      if (budget.left() < 1) return { profile: profileBase(ref, {}), capped: true };
      let profile: SocialProfile | null;
      try {
        const [path, params] = ep.profile(ref);
        profile = ep.parseProfile(await call(path, params, budget), ref);
      } catch (err) {
        if (err instanceof ScrapeError && err.notFound) return null;
        throw err;
      }
      if (!profile) return null;
      if (!ep.posts || !ep.parsePosts) return { profile, capped: false };

      const seen = new Set<string>();
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        if (budget.left() < 1) return { profile, capped: true };
        const [path, params] = ep.posts(ref, cursor);
        let got: PostsPage;
        try {
          got = ep.parsePosts(await call(path, params, budget), ref, now);
        } catch (err) {
          // A feed that fails after some pages keeps what was read; one that fails at once loses only the posts.
          if (err instanceof ScrapeError && !err.fatal) break;
          throw err;
        }
        let older = false;
        for (const p of got.posts) {
          const key = p.url ?? `${p.at.getTime()}:${p.caption?.slice(0, 40)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (p.at < since) {
            older = true;
            continue;
          }
          profile.posts.push(p);
        }
        // Pinned posts can be old while newer ones follow, so one old post alone doesn't stop the read:
        // a page that is all older than the cut-off does.
        const allOld = got.posts.length > 0 && got.posts.every((p) => p.at < since);
        if (profile.posts.length >= maxPosts || !got.next || got.next === cursor || allOld || (older && page > 0 && ref.network !== "tiktok")) break;
        cursor = got.next;
      }
      profile.posts = profile.posts.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, maxPosts);
      return { profile, capped: false };
    },
  };
}
