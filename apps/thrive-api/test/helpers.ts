import type { AppDeps } from "../src/deps.js";
import type { Mailer, SetupReadyEmail, SignInEmail } from "../src/lib/email.js";
import type { SetupPatch, SetupRecord, SetupStore } from "../src/lib/setupStore.js";
import { inlineSetupQueue } from "../src/jobs/setup.worker.js";
import type { Step } from "../src/lib/onboarding.js";
import type { MetaAdAccount, MetaClient, MetaPage } from "../src/lib/meta.js";
import type { AuthStore, ConnectionRecord, LinkRecord, MeRecord } from "../src/lib/store.js";
import { buildServer } from "../src/server.js";
import type {
  BudgetRecord,
  BusinessRecord,
  BusinessStore,
  IdentifyRecord,
  IdentityRecord,
  LookupRecord,
  PlaceRecord,
} from "../src/lib/businessStore.js";
import { inlineIdentifyQueue } from "../src/jobs/identify.worker.js";
import type { BusinessIdentifier, IdentifyInput, ReportedBusiness } from "../src/lib/identify.js";
import type { Candidate } from "../src/lib/channels.js";
import type { PlaceSearcher, SearchInput, SearchUsage } from "../src/lib/placeSearch.js";
import type { FetchedPage, PageFetcher } from "../src/lib/safeFetch.js";
import { inlineQueue } from "../src/jobs/lookup.worker.js";
import { pickHelp, runCounts, type CompanyRow, type TeamStore } from "../src/lib/team.js";
import type { AssetRecord, GatherStore, MetaReadRecord, PastAdRow } from "../src/lib/gather.js";
import type { FactInput, FactRecord } from "../src/lib/facts.js";
import type { FactReader, FactReaderInput } from "../src/lib/factReader.js";
import type { MetaAdDetail, MetaAdMonth, MetaPixel } from "../src/lib/meta.js";
import { inlineMetaReadQueue, startMetaRead } from "../src/jobs/metaRead.worker.js";
import { inlineSocialReadQueue, startSocialRead } from "../src/jobs/socialRead.worker.js";
import { inlinePlanRunQueue, startPlanRun } from "../src/agents/planRun.js";
import type { PlanMessageRecord, PlanRunRecord, PlanRunStore } from "../src/agents/planStore.js";
import { emptyUsage, type AgentModel, type AgentTask } from "../src/agents/runner.js";
import { runTool } from "../src/agents/tools.js";
import { actionRows, type JournalActionRecord, type JournalEntryRecord, type JournalStore } from "../src/journal/store.js";
import type { ReadOptions, SocialSource } from "../src/lib/scrapeCreators.js";
import { ScrapeError } from "../src/lib/scrapeCreators.js";
import { accountKey, type SocialAccountRef, type SocialProfile } from "../src/lib/social.js";
import type { SocialAccountRow, SocialReadRecord } from "../src/lib/gather.js";
import { packChunk, type DataStoreRecord, type SiteEventRecord, type SiteSessionRecord, type SiteStore } from "../src/lib/siteStore.js";
import { SESSION_RECORDING_CAP_BYTES } from "../src/lib/sites.js";

export const SECRET = "test-session-secret-at-least-32-chars-long";
export const WEB = "https://web.test";
export const TOKEN_KEY = "a".repeat(64);

interface MemLink extends LinkRecord {
  tokenHash: string;
  createdAt: Date;
}

/** In-memory AuthStore with the same rules as the Prisma one. */
export function memoryStore(clock: () => Date) {
  const links: MemLink[] = [];
  const users = new Map<string, MeRecord>();
  const connections = new Map<string, ConnectionRecord & Record<string, unknown>>();
  let seq = 0;
  const store: AuthStore = {
    async linkTimesSince(email, since) {
      return links.filter((l) => l.email === email && l.createdAt >= since).map((l) => l.createdAt);
    },
    async createLink({ email, tokenHash, expiresAt }) {
      links.push({ id: `l${++seq}`, email, tokenHash, expiresAt, usedAt: null, createdAt: clock() });
    },
    async userExists(email) {
      return [...users.values()].some((u) => u.email === email);
    },
    async findLink(tokenHash) {
      return links.find((l) => l.tokenHash === tokenHash) ?? null;
    },
    async consumeLink(linkId, email, now) {
      let user = [...users.values()].find((u) => u.email === email);
      if (!user) {
        user = { id: `u${++seq}`, email, step: "business", business: null };
        users.set(user.id, user);
      }
      for (const l of links) if (l.id === linkId || (l.email === email && !l.usedAt)) l.usedAt = now;
      return { id: user.id, email: user.email, step: user.step };
    },
    async useTeamLink(linkId, email, now) {
      for (const l of links) if (l.id === linkId || (l.email === email && !l.usedAt)) l.usedAt = now;
    },
    async findMe(userId) {
      return users.get(userId) ?? null;
    },
    async getStep(userId) {
      return users.get(userId)?.step ?? null;
    },
    async setStep(userId, step) {
      users.get(userId)!.step = step;
    },
    async getConnection(userId) {
      return connections.get(userId) ?? null;
    },
    async saveConnection(userId, c) {
      connections.set(userId, { ...c, adAccountId: null, adAccountName: null, adAccountCurrency: null, pageId: null, pageName: null });
    },
    async saveSelection(userId, sel) {
      Object.assign(connections.get(userId)!, sel);
    },
    async deleteConnection(userId) {
      connections.delete(userId);
    },
  };
  return { store, links, users, connections, setStep: (id: string, step: Step) => void (users.get(id)!.step = step) };
}

export function fakeMailer() {
  const sent: SignInEmail[] = [];
  const ready: SetupReadyEmail[] = [];
  const state = { readyError: null as Error | null };
  const mailer: Mailer = {
    async sendSignInLink(e) {
      sent.push(e);
    },
    async sendSetupReady(e) {
      if (state.readyError) throw state.readyError;
      ready.push(e);
    },
  };
  return { mailer, sent, ready, state };
}

export const account = (over: Partial<MetaAdAccount> = {}): MetaAdAccount => ({
  id: "act_1",
  name: "Thrive",
  currency: "USD",
  accountStatus: 1,
  hasPaymentMethod: true,
  paymentLabel: "Visa ending 4242",
  amountSpentCents: 12000,
  canAdvertise: true,
  ...over,
});

export const page = (over: Partial<MetaPage> = {}): MetaPage => ({ id: "p1", name: "Thrive", followers: 2140, canAdvertise: true, ...over });

/** Fake Meta with settable answers; records the calls routes make. */
export function fakeMeta() {
  const state = {
    granted: ["ads_management", "ads_read", "pages_show_list"],
    userName: "Sam Owner" as string | null,
    adAccounts: [account()] as MetaAdAccount[],
    pages: [page()] as MetaPage[],
    lastSpend: new Map<string, Date>(),
    exchangeError: null as Error | null,
    assetsError: null as Error | null,
    codes: [] as { code: string; redirectUri: string }[],
    revoked: [] as string[],
    /** min_daily_budget of every ad account; null means Meta doesn't say */
    minDaily: 100 as number | null,
    minDailyError: null as Error | null,
    minDailyCalls: [] as string[],
    /** Campaigns setup made: [adAccountId, name] */
    campaigns: [] as { adAccountId: string; name: string }[],
    campaignError: null as Error | null,
    /** Ad-month rows by ad account; every window gets the rows whose month falls in it. */
    adMonths: new Map<string, MetaAdMonth[]>(),
    /** Errors adMonths throws, by ad account. */
    adMonthsError: new Map<string, Error>(),
    adDetails: new Map<string, MetaAdDetail>(),
    pixels: [] as MetaPixel[],
    pixelEvents: [] as string[],
    /** Every Graph read of insights: [adAccountId, since, until] */
    insightCalls: [] as [string, string, string][],
  };
  const client: MetaClient = {
    async exchangeCode(code, redirectUri) {
      state.codes.push({ code, redirectUri });
      if (state.exchangeError) throw state.exchangeError;
      return { token: `token-for-${code}`, expiresAt: null };
    },
    async me() {
      return { id: "meta-user-1", name: state.userName, granted: state.granted, declined: [] };
    },
    async adAccounts() {
      if (state.assetsError) throw state.assetsError;
      return state.adAccounts;
    },
    async pages() {
      if (state.assetsError) throw state.assetsError;
      return state.pages;
    },
    async lastSpendAt(_t, id) {
      return state.lastSpend.get(id) ?? null;
    },
    async minDailyBudget(_t, id) {
      state.minDailyCalls.push(id);
      if (state.minDailyError) throw state.minDailyError;
      return state.minDaily;
    },
    async revoke(token) {
      state.revoked.push(token);
    },
    async adMonths(_t, adAccountId, since, until) {
      state.insightCalls.push([adAccountId, since, until]);
      const err = state.adMonthsError.get(adAccountId);
      if (err) throw err;
      return (state.adMonths.get(adAccountId) ?? []).filter((m) => m.dateStart >= since && m.dateStart <= until);
    },
    async adDetails(_t, ids) {
      return new Map(ids.filter((id) => state.adDetails.has(id)).map((id) => [id, state.adDetails.get(id)!]));
    },
    async pixels() {
      return state.pixels;
    },
    async pixelEvents() {
      return state.pixelEvents;
    },
    async createPausedCampaign(_t, adAccountId, name) {
      if (state.campaignError) throw state.campaignError;
      state.campaigns.push({ adAccountId, name });
      return `cmp_${state.campaigns.length}`;
    },
  };
  return { client, state };
}

/** In-memory BusinessStore with the same rules as the Prisma one. */
export function memoryBusinessStore(clock: () => Date) {
  const businesses = new Map<string, BusinessRecord>();
  const lookups = new Map<string, LookupRecord & { usage?: unknown; crawl?: unknown; costMicros?: number; error?: string | null }>();
  const places = new Map<string, (PlaceRecord & { businessId: string })[]>();
  const support: {
    id: string;
    userId: string;
    reason: string | null;
    contact: string;
    channel: string;
    name: string | null;
    note: string | null;
    step: string;
    createdAt: Date;
    handledAt: Date | null;
    handledBy: string | null;
  }[] = [];
  const budgets = new Map<string, BudgetRecord>();
  /** Identity fields by user id, for businesses that have them. */
  const identities = new Map<string, Omit<IdentityRecord, "name">>();
  const identifies = new Map<string, IdentifyRecord & { usage?: unknown; costMicros?: number; error?: string | null }>();
  let seq = 0;
  const byBusiness = (id: string) => places.get(id) ?? places.set(id, []).get(id)!;
  const store: BusinessStore = {
    async getBusiness(userId) {
      return businesses.get(userId) ?? null;
    },
    async getBusinessById(id) {
      return [...businesses.values()].find((b) => b.id === id) ?? null;
    },
    async saveBusiness(userId, b) {
      const prev = businesses.get(userId);
      const next = { ...prev, id: prev?.id ?? `b${++seq}`, userId, name: b.name, presence: b.presence };
      if (prev && (prev.name !== b.name || prev.presence !== b.presence)) places.set(prev.id, []);
      businesses.set(userId, next);
      return next;
    },
    async getIdentity(userId) {
      const b = businesses.get(userId);
      if (!b) return null;
      const i = identities.get(userId);
      return {
        name: b.name,
        description: i?.description ?? null,
        city: i?.city ?? null,
        category: i?.category ?? null,
        website: i?.website ?? null,
        phone: i?.phone ?? null,
        logoUrl: i?.logoUrl ?? null,
        socials: i?.socials ?? null,
        identifiedAt: i?.identifiedAt ?? null,
      };
    },
    async saveIdentity(userId, i) {
      const prev = businesses.get(userId);
      const next: BusinessRecord = {
        id: prev?.id ?? `b${++seq}`,
        userId,
        name: i.name,
        presence: prev?.presence ?? null,
        website: i.website,
        socials: i.socials,
        identifiedAt: i.at,
      };
      if (prev && prev.name !== i.name) places.set(prev.id, []);
      businesses.set(userId, next);
      const { at, name: _n, ...rest } = i;
      identities.set(userId, { ...rest, identifiedAt: at });
      return { ...next };
    },
    async createIdentify(userId, i) {
      const row = { id: `id${++seq}`, userId, ...i, status: "queued" as const, candidates: [], chosenId: null, rejectedAt: null, createdAt: clock() };
      identifies.set(row.id, row);
      return structuredClone(row);
    },
    async getIdentify(id) {
      const r = identifies.get(id);
      return r ? structuredClone(r) : null;
    },
    async latestIdentify(userId) {
      const all = [...identifies.values()].filter((r) => r.userId === userId);
      return all.length ? structuredClone(all.at(-1)!) : null;
    },
    async recentIdentifies(userId, limit) {
      return [...identifies.values()].filter((r) => r.userId === userId).reverse().slice(0, limit).map((r) => structuredClone(r));
    },
    async identifiesSince(userId, since) {
      return [...identifies.values()].filter((r) => r.userId === userId && r.createdAt >= since).length;
    },
    async updateIdentify(id, patch) {
      Object.assign(identifies.get(id)!, structuredClone(patch));
    },
    async createLookup(businessId, l) {
      const userId = [...businesses.values()].find((b) => b.id === businessId)!.userId;
      const row = { id: `lk${++seq}`, businessId, userId, status: "queued" as const, ...l, createdAt: clock() };
      lookups.set(row.id, row);
      return { ...row, checks: l.checks.map((c) => ({ ...c })) };
    },
    async getLookup(id) {
      const l = lookups.get(id);
      return l ? { ...l, checks: l.checks.map((c) => ({ ...c })) } : null;
    },
    async latestLookup(businessId) {
      const all = [...lookups.values()].filter((l) => l.businessId === businessId);
      return all.at(-1) ?? null;
    },
    async lookupsSince(businessId, since) {
      return [...lookups.values()].filter((l) => l.businessId === businessId && l.createdAt >= since).length;
    },
    async updateLookup(id, patch) {
      const l = lookups.get(id)!;
      Object.assign(l, patch, patch.checks ? { checks: patch.checks.map((c) => ({ ...c })) } : {});
    },
    async listPlaces(businessId) {
      return byBusiness(businessId).map(({ businessId: _b, ...p }) => ({ ...p }));
    },
    async addPlaces(businessId, lookupId, list: Candidate[]) {
      const rows = list.map((p) => ({
        id: `pl${++seq}`,
        businessId,
        kind: p.kind,
        name: p.name,
        label: p.label,
        url: p.url ?? null,
        phone: p.phone ?? null,
        source: (lookupId ? "lookup" : "user") as PlaceRecord["source"],
        confidence: p.confidence,
        checked: p.checked ?? p.confidence !== "low",
        confirmed: false,
        lookupId,
      }));
      byBusiness(businessId).push(...rows);
      return rows.map(({ businessId: _b, ...p }) => ({ ...p }));
    },
    async setChecked(businessId, list) {
      for (const { id, checked } of list) {
        const p = byBusiness(businessId).find((x) => x.id === id);
        if (p) p.checked = checked;
      }
    },
    async renameBusiness(userId, name) {
      const b = businesses.get(userId);
      if (b) b.name = name;
    },
    async setListed(businessId, ids, listed) {
      for (const p of byBusiness(businessId)) {
        if (ids.includes(p.id)) {
          p.checked = listed;
          p.confirmed = listed;
        }
      }
    },
    async confirmPlaces(businessId) {
      let n = 0;
      for (const p of byBusiness(businessId)) {
        p.confirmed = p.checked;
        if (p.checked) n++;
      }
      return n;
    },
    async createSupportRequest(r) {
      const id = `sr${support.length + 1}`;
      support.push({ id, userId: r.userId, reason: r.reason ?? null, contact: r.contact, channel: r.channel, name: r.name ?? null, note: r.note ?? null, step: r.step, createdAt: clock(), handledAt: null, handledBy: null });
      return { id };
    },
    async getBudget(userId) {
      if (!businesses.has(userId)) return null;
      return budgets.get(userId) ?? { weeklyCents: null, currency: "USD", requestKey: null };
    },
    async saveBudget(userId, b) {
      if (!businesses.has(userId)) throw new Error("no business");
      budgets.set(userId, { weeklyCents: b.weeklyCents, currency: b.currency, requestKey: b.requestKey });
    },
  };
  return { store, businesses, lookups, places, support, budgets, identities, identifies };
}

/** In-memory SetupStore with the same rules as the Prisma one. */
export function memorySetupStore() {
  const rows = new Map<string, SetupRecord>();
  let seq = 0;
  const store: SetupStore = {
    async get(userId) {
      const r = [...rows.values()].find((x) => x.userId === userId);
      return r ? structuredClone(r) : null;
    },
    async getById(id) {
      const r = rows.get(id);
      return r ? structuredClone(r) : null;
    },
    async start(userId, at) {
      const old = [...rows.values()].find((x) => x.userId === userId);
      const row: SetupRecord = {
        id: old?.id ?? `setup_${++seq}`,
        userId,
        status: "running",
        attempt: (old?.attempt ?? 0) + 1,
        steps: [],
        error: null,
        metaCampaignId: old?.metaCampaignId ?? null,
        startedAt: at,
        finishedAt: null,
        emailedAt: old?.emailedAt ?? null,
      };
      rows.set(row.id, row);
      return structuredClone(row);
    },
    async update(id, patch: SetupPatch) {
      const r = rows.get(id);
      if (!r) throw new Error("no setup");
      Object.assign(r, structuredClone(patch));
    },
  };
  return { store, rows };
}

/** Pages by URL; anything else fails like a dead site. */
export function fakeWeb(pages: Record<string, Partial<FetchedPage>> = {}) {
  const requested: string[] = [];
  const fetchPage: PageFetcher = async (url) => {
    requested.push(url);
    const hit = pages[url] ?? pages[url.replace(/\/$/, "")];
    if (!hit) throw new Error(`fetch failed: ${url}`);
    return { url: hit.url ?? url, status: hit.status ?? 200, html: hit.html ?? "" };
  };
  return { fetchPage, pages, requested };
}

export const usage = (over: Partial<SearchUsage> = {}): SearchUsage => ({
  model: "claude-opus-5-5",
  input_tokens: 20_000,
  output_tokens: 2_000,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  web_search_requests: 4,
  rounds: 1,
  refused: false,
  fallback_used: false,
  ...over,
});

/** "Find your business" search that returns whatever the test sets, and records what it was asked. */
export function fakeIdentifier() {
  const state = {
    /** What each search reports, in order; the last one repeats. */
    results: [[]] as ReportedBusiness[][],
    error: null as Error | null,
    hold: null as Promise<void> | null,
    inputs: [] as IdentifyInput[],
  };
  const identifier: BusinessIdentifier = {
    async identify(input) {
      state.inputs.push(structuredClone(input));
      if (state.hold) await state.hold;
      if (state.error) throw state.error;
      const next = state.results.length > 1 ? state.results.shift()! : state.results[0]!;
      return { businesses: structuredClone(next), usage: usage({ web_search_requests: 3 }) };
    },
  };
  return { identifier, state };
}

/** A match as Claude would report it: Rosa's Kitchen in Newark, seen on its website and Google. */
export const reported = (over: Partial<ReportedBusiness> = {}): ReportedBusiness => ({
  name: "Rosa’s Kitchen",
  category: "Mexican restaurant",
  city: "Newark, NJ",
  address: "12 Ferry St, Newark, NJ",
  website: "https://rosaskitchen.com/",
  instagram: "https://www.instagram.com/rosaskitchennj",
  facebook: null,
  phone: "+19735550142",
  maps_url: null,
  in_area: null,
  evidence: [
    { source: "website", url: "https://rosaskitchen.com/", matched: ["name", "city"] },
    { source: "google", url: null, matched: ["name", "city", "website"] },
  ],
  ...over,
});

/** Search that returns whatever the test sets, and records what it was asked. */
export function fakeSearcher() {
  const state = {
    places: [] as Candidate[],
    /** Their own pages search "found", read in pass 2. */
    pages: [] as string[],
    clues: [] as { type: "handle" | "phone" | "email" | "name"; value: string }[],
    /** Results for follow-up rounds, used in order; empty rounds after that. */
    followUps: [] as { places?: Candidate[]; pages?: string[] }[],
    error: null as Error | null,
    searches: 4,
    inputs: [] as SearchInput[],
    /** When set, searches wait for it, so a test can look at a running lookup. */
    hold: null as Promise<void> | null,
    /** Pause before each search, for local previews. */
    delayMs: 0,
  };
  const searcher: PlaceSearcher = {
    async search(input, hooks) {
      state.inputs.push(input);
      for (let i = 0; i < state.searches; i++) {
        if (state.delayMs) await new Promise((r) => setTimeout(r, state.delayMs));
        await hooks?.onSearch?.();
      }
      if (state.hold) await state.hold;
      if (state.error) throw state.error;
      if (input.follow) {
        const next = state.followUps.shift() ?? {};
        return { places: (next.places ?? []).map((p) => ({ ...p })), pages: next.pages ?? [], clues: [], usage: usage({ web_search_requests: 2 }) };
      }
      return {
        places: state.places.map((p) => ({ ...p })),
        pages: [...state.pages],
        clues: [...state.clues],
        usage: usage({ web_search_requests: state.searches }),
      };
    },
  };
  return { searcher, state };
}

/** In-memory TeamStore over the memory auth and business stores. */
export function memoryTeamStore(
  mem: ReturnType<typeof memoryStore>,
  biz: ReturnType<typeof memoryBusinessStore>,
  clock: () => Date,
  gather?: ReturnType<typeof memoryGatherStore>,
): TeamStore {
  const clearAll = (o: object) => Object.values(o).forEach((v) => v instanceof Map && v.clear());
  const resetData = async () => {
    const accounts = mem.users.size;
    clearAll(mem);
    clearAll(biz);
    if (gather) clearAll(gather);
    return { accounts };
  };
  const helpOf = (userId: string) =>
    biz.support.filter((r) => r.userId === userId).reverse().map(({ userId: _u, ...r }) => ({ ...r }));
  const row = (u: MeRecord): CompanyRow => {
    const b = biz.businesses.get(u.id) ?? null;
    const help = helpOf(u.id);
    const c = mem.connections.get(u.id);
    const lookups = b ? [...biz.lookups.values()].filter((l) => l.businessId === b.id) : [];
    const budget = biz.budgets.get(u.id);
    return {
      userId: u.id,
      businessId: b?.id ?? null,
      name: b?.name ?? null,
      ownerEmail: u.email,
      step: u.step,
      signedUpAt: clock(),
      lastLoginAt: null,
      pageName: (c?.pageName as string | null) ?? null,
      adAccountName: (c?.adAccountName as string | null) ?? null,
      weeklyBudgetCents: budget?.weeklyCents ?? null,
      currency: budget?.weeklyCents != null ? budget.currency : null,
      placesKept: b ? (biz.places.get(b.id) ?? []).filter((p) => p.confirmed).length : 0,
      lastLookupAt: lookups.at(-1)?.createdAt ?? null,
      lastLookupStatus: lookups.at(-1)?.status ?? null,
      lastActiveAt: help[0]?.createdAt ?? clock(),
      help: pickHelp(help),
      openHelp: help.filter((r) => !r.handledAt).length,
      facts: null,
    };
  };
  const matching = (q: string | null) => {
    const needle = q?.toLowerCase();
    const rows = [...mem.users.values()].map(row);
    return needle ? rows.filter((r) => r.ownerEmail.includes(needle) || (r.name ?? "").toLowerCase().includes(needle)) : rows;
  };
  return {
    resetData,
    async listCompanies({ q, sort, filter, skip, take }) {
      const hit = matching(q).filter((r) =>
        filter === "done" ? r.step === "ready" : filter === "setup" ? r.step !== "ready" : filter === "help" ? r.openHelp > 0 : true,
      );
      if (sort === "name") hit.sort((a, b) => (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff"));
      else hit.reverse();
      // Stable, so newest first within each group.
      if (sort === "attention") hit.sort((a, b) => Number(b.openHelp > 0) - Number(a.openHelp > 0));
      return hit.slice(skip, skip + take);
    },
    async countCompanies(q) {
      const rows = matching(q);
      return { all: rows.length, done: rows.filter((r) => r.step === "ready").length, help: rows.filter((r) => r.openHelp > 0).length };
    },
    async getCompany(userId) {
      const u = mem.users.get(userId);
      if (!u) return null;
      const b = biz.businesses.get(userId) ?? null;
      const runs = b ? [...biz.lookups.values()].filter((l) => l.businessId === b.id).reverse() : [];
      return {
        ...row(u),
        businessUpdatedAt: biz.businesses.get(userId) ? clock() : null,
        phone: null,
        presence: b?.presence ?? null,
        userNotes: null,
        description: biz.identities.get(userId)?.description ?? null,
        city: biz.identities.get(userId)?.city ?? null,
        helpRequests: helpOf(userId),
        places: b ? (biz.places.get(b.id) ?? []).map((p) => ({ id: p.id, kind: p.kind, name: p.name, label: p.label, url: p.url, phone: p.phone, source: p.source, confidence: p.confidence, confirmed: p.confirmed })) : [],
        runs: runs.map((l) => ({
          id: l.id,
          status: l.status,
          attempt: l.attempt,
          query: b!.name,
          hint: l.hint,
          createdAt: l.createdAt,
          startedAt: null,
          finishedAt: null,
          costMicros: l.costMicros ?? null,
          ...runCounts(l.crawl, l.usage),
          error: l.error ?? null,
        })),
      };
    },
    async markHelpHandled(userId, requestId, by, at) {
      const r = biz.support.find((x) => x.id === requestId && x.userId === userId);
      if (!r) return null;
      if (!r.handledAt) Object.assign(r, { handledAt: at, handledBy: by });
      const { userId: _u, ...rest } = r;
      return { ...rest };
    },
  };
}

/** In-memory GatherStore with the Prisma one's rules. */
export function memoryGatherStore(biz: ReturnType<typeof memoryBusinessStore>, clock: () => Date) {
  const facts = new Map<string, FactRecord & { businessId: string }>();
  const assets = new Map<string, AssetRecord & { businessId: string }>();
  const reads = new Map<string, Omit<MetaReadRecord, "userId">>();
  const pastAds = new Map<string, PastAdRow[]>();
  const socialReads = new Map<string, SocialReadRecord>();
  const socialAccounts = new Map<string, SocialAccountRow[]>();
  let seq = 0;
  const userOf = (businessId: string) => [...biz.businesses.values()].find((b) => b.id === businessId)?.userId ?? "";
  const withUser = (r: Omit<MetaReadRecord, "userId">): MetaReadRecord => ({ ...r, userId: userOf(r.businessId) });
  const store: GatherStore = {
    async saveFacts(businessId, source, run, list: FactInput[]) {
      const keys = new Set(list.map((f) => f.key));
      for (const f of facts.values()) if (f.businessId === businessId && f.source === source && keys.has(f.key) && !f.replacedAt) f.replacedAt = clock();
      for (const f of list) {
        const id = `fact${++seq}`;
        facts.set(id, {
          id, businessId, source, key: f.key, value: f.value, confidence: f.confidence, sourceUrl: f.sourceUrl ?? null, evidence: f.evidence ?? null,
          lookupId: run.lookupId ?? null, metaReadId: run.metaReadId ?? null, observedAt: clock(), replacedAt: null,
        });
      }
      return list.length;
    },
    async listFacts(businessId) {
      return [...facts.values()].filter((f) => f.businessId === businessId).map(({ businessId: _b, ...f }) => f);
    },
    async addAssets(businessId, source, _run, list) {
      let n = 0;
      for (const a of list) {
        if ([...assets.values()].some((x) => x.businessId === businessId && x.url === a.url)) continue;
        const id = `asset${++seq}`;
        assets.set(id, { id, businessId, source, kind: a.kind, url: a.url, pageUrl: a.pageUrl ?? null, description: a.description ?? null, createdAt: clock() });
        n++;
      }
      return n;
    },
    async listAssets(businessId) {
      return [...assets.values()].filter((a) => a.businessId === businessId).map(({ businessId: _b, ...a }) => a);
    },
    async createMetaRead(businessId, trigger) {
      const r = {
        id: `read${++seq}`, businessId, status: "queued" as const, trigger, adAccounts: null, ads: null, monthRows: null,
        stoppedBy: null, error: null, startedAt: null, finishedAt: null, createdAt: clock(),
      };
      reads.set(r.id, r);
      return withUser(r);
    },
    async getMetaRead(id) {
      const r = reads.get(id);
      return r ? withUser(r) : null;
    },
    async latestMetaRead(businessId) {
      const r = [...reads.values()].filter((x) => x.businessId === businessId).at(-1);
      return r ? withUser(r) : null;
    },
    async listMetaReads(businessId, take) {
      return [...reads.values()].filter((x) => x.businessId === businessId).reverse().slice(0, take).map(withUser);
    },
    async updateMetaRead(id, patch) {
      const r = reads.get(id);
      if (r) Object.assign(r, patch);
    },
    async replacePastAds(businessId, _id, rows) {
      pastAds.set(businessId, rows.map((r) => ({ ...r })));
    },
    async listPastAds(businessId) {
      return [...(pastAds.get(businessId) ?? [])].sort((a, b) => b.month.getTime() - a.month.getTime());
    },
    async createSocialRead(businessId, trigger) {
      const r: SocialReadRecord = {
        id: `social${++seq}`, businessId, status: "queued", trigger, accounts: null, posts: null, credits: null,
        stoppedBy: null, error: null, startedAt: null, finishedAt: null, createdAt: clock(),
      };
      socialReads.set(r.id, r);
      return { ...r };
    },
    async getSocialRead(id) {
      const r = socialReads.get(id);
      return r ? { ...r } : null;
    },
    async latestSocialRead(businessId) {
      const r = [...socialReads.values()].filter((x) => x.businessId === businessId).at(-1);
      return r ? { ...r } : null;
    },
    async listSocialReads(businessId, take) {
      return [...socialReads.values()].filter((x) => x.businessId === businessId).reverse().slice(0, take).map((r) => ({ ...r }));
    },
    async updateSocialRead(id, patch) {
      const r = socialReads.get(id);
      if (r) Object.assign(r, patch);
    },
    async replaceSocialAccounts(businessId, _id, rows) {
      socialAccounts.set(businessId, rows.map((r) => ({ ...r })));
    },
    async listSocialAccounts(businessId) {
      return [...(socialAccounts.get(businessId) ?? [])].sort((a, b) => a.network.localeCompare(b.network) || a.handle.localeCompare(b.handle));
    },
  };
  return { store, facts, assets, reads, pastAds, socialReads, socialAccounts };
}

/**
 * Social source that answers from profiles the test sets, by account. Unknown accounts don't exist.
 * Each read costs 1 credit plus 1 per page of 10 posts.
 */
export function fakeSocialSource() {
  const state = {
    profiles: new Map<string, Omit<SocialProfile, keyof SocialAccountRef>>(),
    reads: [] as string[],
    errors: new Map<string, ScrapeError>(),
  };
  const source: SocialSource = {
    async read(ref, opts: ReadOptions) {
      state.reads.push(accountKey(ref));
      const err = state.errors.get(accountKey(ref));
      if (err) throw err;
      const p = state.profiles.get(accountKey(ref));
      opts.budget.spend(1);
      if (!p) return null;
      const posts = p.posts.filter((x) => x.at >= opts.since);
      const out: typeof posts = [];
      let capped = false;
      for (let i = 0; i < posts.length && out.length < opts.maxPosts; i += 10) {
        if (opts.budget.left() < 1) {
          capped = true;
          break;
        }
        opts.budget.spend(1);
        out.push(...posts.slice(i, i + 10));
      }
      return { profile: { ...ref, ...p, posts: out.slice(0, opts.maxPosts) }, capped };
    },
  };
  return { source, state };
}

/** Fact reader that returns what the test sets, and records the pages it was given. */
export function fakeFactReader() {
  const state = { facts: [] as FactInput[], inputs: [] as FactReaderInput[], costMicros: 50_000, error: null as Error | null };
  const reader: FactReader = {
    async read(input) {
      state.inputs.push(input);
      if (state.error) throw state.error;
      return {
        facts: state.facts,
        usage: {
          model: "claude-opus-5-5", input_tokens: state.costMicros / 4, output_tokens: 0, cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0, web_search_requests: 0, rounds: 1, refused: false, fallback_used: false,
        },
      };
    },
  };
  return { reader, state };
}

/** In-memory PlanRunStore. */
export function memoryPlanRunStore(biz: ReturnType<typeof memoryBusinessStore>, clock: () => Date) {
  const runs = new Map<string, Omit<PlanRunRecord, "userId">>();
  const messages = new Map<string, PlanMessageRecord[]>();
  let seq = 0;
  const withUser = (r: Omit<PlanRunRecord, "userId">): PlanRunRecord => ({
    ...r,
    stoppedAgents: [...r.stoppedAgents],
    userId: [...biz.businesses.values()].find((b) => b.id === r.businessId)?.userId ?? "",
  });
  const store: PlanRunStore = {
    async createRun(businessId, trigger) {
      const r = {
        id: `run${++seq}`, businessId, status: "queued" as const, step: 1, trigger, stoppedAgents: [], result: null, usage: null,
        costMicros: null, error: null, startedAt: null, finishedAt: null, createdAt: clock(),
      };
      runs.set(r.id, r);
      return withUser(r);
    },
    async getRun(id) {
      const r = runs.get(id);
      return r ? withUser(r) : null;
    },
    async latestRun(businessId) {
      const r = [...runs.values()].filter((x) => x.businessId === businessId).at(-1);
      return r ? withUser(r) : null;
    },
    async listRuns(businessId, take) {
      return [...runs.values()].filter((x) => x.businessId === businessId).reverse().slice(0, take)
        .map((r) => ({ ...withUser(r), messageCount: messages.get(r.id)?.length ?? 0 }));
    },
    async updateRun(id, patch) {
      const r = runs.get(id);
      if (r) Object.assign(r, patch);
    },
    async addMessage(runId, m) {
      const rec: PlanMessageRecord = { id: `msg${++seq}`, step: m.step, from: m.from, to: m.to, text: m.text, attachment: m.attachment ?? null, data: m.data ?? null, at: clock() };
      messages.set(runId, [...(messages.get(runId) ?? []), rec]);
      return rec;
    },
    async listMessages(runId) {
      return [...(messages.get(runId) ?? [])];
    },
  };
  return { store, runs, messages };
}

/** In-memory JournalStore. */
export function memoryJournalStore(clock: () => Date) {
  const entries = new Map<string, JournalEntryRecord>();
  let seq = 0;
  const copy = (e: JournalEntryRecord): JournalEntryRecord => ({ ...e, actions: e.actions.map((a) => ({ ...a })) });
  const findAction = (id: string) => {
    for (const e of entries.values()) {
      const a = e.actions.find((x) => x.id === id);
      if (a) return { e, a };
    }
    return null;
  };
  const store: JournalStore = {
    async saveDraft(businessId, input) {
      const old = [...entries.values()].find((e) => e.businessId === businessId && e.date === input.date);
      if (old?.status === "published") return { conflict: "published" };
      if (old) entries.delete(old.id);
      const id = `entry${++seq}`;
      const actions: JournalActionRecord[] = actionRows(input).map((a) => ({ ...a, id: `act${++seq}`, entryId: id, status: "waiting", decidedAt: null }));
      const e: JournalEntryRecord = {
        id, businessId, date: input.date, kind: input.kind, status: "draft", title: input.title, summary: input.summary,
        blocks: input.blocks, planRunId: input.plan_run_id ?? null, reviewedBy: null, reviewedAt: null, holdNote: null, publishedAt: null,
        createdAt: clock(), actions,
      };
      entries.set(id, e);
      return { entry: copy(e) };
    },
    async getEntry(id) {
      const e = entries.get(id);
      return e ? copy(e) : null;
    },
    async list(businessId, opts) {
      return [...entries.values()]
        .filter((e) => e.businessId === businessId && (!opts.status || e.status === opts.status) && (!opts.before || e.date < opts.before))
        .sort((a, b) => (a.date < b.date ? 1 : -1))
        .slice(0, opts.take)
        .map(copy);
    },
    async listByStatus(status, take) {
      return [...entries.values()]
        .filter((e) => e.status === status)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .slice(0, take)
        .map(copy);
    },
    async review(id, status, by, at, note) {
      const e = entries.get(id);
      if (!e) return null;
      const holdNote = status === "held" ? (note ?? null) : null;
      Object.assign(e, { status, reviewedBy: by, reviewedAt: at, holdNote, publishedAt: status === "published" ? at : null });
      return copy(e);
    },
    async getAction(id) {
      const f = findAction(id);
      return f ? { ...f.a, businessId: f.e.businessId, entryStatus: f.e.status } : null;
    },
    async decideAction(id, status, at) {
      const f = findAction(id);
      if (!f || f.a.status !== "waiting") return null;
      Object.assign(f.a, { status, decidedAt: at });
      return { ...f.a };
    },
  };
  return { store, entries };
}

/** A plan as a planner would hand it in. */
export function fakePlan(title: string, over: Record<string, unknown> = {}) {
  return {
    title, goal: "Orders", audience: "People within 3 miles", offer: "2-for-1 tacos", format: "photo", idea: `Show ${title}.`,
    headline: title, primary_text: "Fresh tacos tonight.", call_to_action: "Order now", asset_ids: [], weekly_budget: "$150",
    budget_split: "Tue to Thu evenings", measure: "Purchase events", why: ["Past ad 'Taco Tuesday' cost $8.57 per result"], risks: [], ...over,
  };
}

/**
 * A stand-in for Claude. By default every agent hands in good work; reviewers rate planners by `ranking`, best first.
 * `answer` can replace what any agent hands in (return undefined to keep the default). Tool calls go through the
 * real tool runner, so access rules apply.
 */
export function fakeEntryDraft() {
  return {
    title: "Your first plan: a kitchen reel for dinner orders.",
    summary: "Video brought orders for half what photos did, and most orders come Thursday to Saturday evening.",
    approve_title: "Approve your first ad",
    approve_reason: "A 12-second reel of tacos being made. It starts when you say yes.",
    the_ad: "Tacos made on the line, ending on the Order now button.",
    budget: "$100 Thursday to Saturday evenings, $50 the rest of the week.",
    why: ["Your 2 video ads got orders at $3.10 each.", "14 reviews mention watching the food being made."],
  };
}

export function fakeAgentModel(opts: {
  ranking?: string[];
  answer?: (task: AgentTask) => unknown;
  toolCalls?: (task: AgentTask) => { name: string; input: unknown }[];
  costMicros?: number;
} = {}) {
  const ranking = opts.ranking ?? ["planner_content", "planner_promo", "planner_local", "planner_retargeting"];
  const tasks: AgentTask[] = [];
  const toolResults: { agent: string; name: string; isError: boolean; content: string }[] = [];
  const model: AgentModel = {
    async work(task) {
      tasks.push(task);
      for (const c of opts.toolCalls?.(task) ?? []) {
        const r = await runTool(task.ctx, c.name, c.input);
        toolResults.push({ agent: task.agent, name: c.name, ...r });
      }
      const custom = opts.answer?.(task);
      let output: unknown = custom;
      if (custom === undefined) {
        if (task.submit.name === "submit_facts_note") output = { summary: ["Busiest Tuesday to Thursday."], filled: [], still_unknown: ["prices"] };
        else if (task.submit.name === "submit_journal_entry") output = fakeEntryDraft();
        else if (task.submit.name === "submit_ad_research") output = fakeResearch();
        else if (task.submit.name === "submit_plan") {
          const v2 = task.prompt.includes("Rewrite it");
          output = fakePlan(`${task.agent.replace("planner_", "")}${v2 ? " v2" : ""}`);
        } else {
          const ids = [...task.prompt.matchAll(/<plan id="([a-z_]+)"/g)].map((m) => m[1]!);
          output = {
            plans: ids.map((id) => {
              const score = 5 - Math.max(0, ranking.indexOf(id));
              const a = { score, reason: `${id} reason` };
              return { plan_id: id, scores: { right_people: a, clear_offer: a, budget_makes_sense: a, stops_the_scroll: a, can_measure: a }, fix: `Fix ${id}` };
            }),
          };
        }
      }
      return { output, usage: { ...emptyUsage(), turns: 1, input_tokens: 1000, output_tokens: 100 }, costMicros: opts.costMicros ?? 10_000, error: output ? null : "no_answer" };
    },
  };
  return { model, tasks, toolResults };
}

export function fakeResearch() {
  return {
    summary: ["Taco places that show one close-up plate with a priced lunch special keep their ads running for months."],
    examples: [
      {
        advertiser: "Hacienda Don Cuco",
        link: "https://www.facebook.com/ads/library/?id=437693005479177",
        running_since: "2024-09",
        shows: "Three street tacos with rice and beans",
        offer: "Lunch special",
        button: "Order now, to the ordering page",
        why_it_fits: "Same food, same lunch crowd.",
      },
    ],
    patterns: [{ pattern: "Priced lunch special", why: "Hacienda Don Cuco has run it since 2024-09.", we_have: "A close-up taco photo; we need the lunch price." }],
    avoid: ["AI-made food photos"],
  };
}

export const TEAM_EMAIL = "staff@thrive.com";

export async function testApp(
  overrides: Partial<AppDeps> & { searcher?: PlaceSearcher | null; createPausedCampaign?: boolean } = {},
) {
  let now = new Date("2026-12-16T12:00:00Z");
  const clock = () => now;
  const mem = memoryStore(clock);
  const mail = fakeMailer();
  const meta = fakeMeta();
  const biz = memoryBusinessStore(clock);
  const web = fakeWeb();
  const search = fakeSearcher();
  const ident = fakeIdentifier();
  const { searcher: searcherOverride, createPausedCampaign = false, ...depOverrides } = overrides;
  const setup = memorySetupStore();
  const gather = memoryGatherStore(biz, clock);
  const facts = fakeFactReader();
  const metaReads = inlineMetaReadQueue({
    gather: gather.store,
    auth: mem.store,
    business: biz.store,
    meta: meta.client,
    tokenKey: TOKEN_KEY,
    now: clock,
    afterRead: async (businessId, trigger) => {
      if (trigger === "setup") await startPlanRun(planRuns.store, planRunQueue, businessId, "setup");
    },
  });
  const social = fakeSocialSource();
  const socialReads = inlineSocialReadQueue({ gather: gather.store, business: biz.store, source: social.source, themes: null, now: clock });
  const planRuns = memoryPlanRunStore(biz, clock);
  const agents = fakeAgentModel();
  const journal = memoryJournalStore(clock);
  const sites = memorySiteStore(biz);
  const planRunQueue = inlinePlanRunQueue({ runs: planRuns.store, business: biz.store, gather: gather.store, journal: journal.store, model: agents.model, now: clock });
  const setupQueue = inlineSetupQueue({
    setup: setup.store,
    auth: mem.store,
    business: overrides.business ?? biz.store,
    meta: meta.client,
    tokenKey: TOKEN_KEY,
    mailer: mail.mailer,
    webUrl: WEB,
    createPausedCampaign,
    now: clock,
    readMeta: async (userId) => {
      const b = await biz.store.getBusiness(userId);
      if (b) await startMetaRead(gather.store, metaReads, b.id, "setup");
    },
  }, { held: true });
  const queue = inlineQueue({
    store: overrides.business ?? biz.store,
    fetchPage: overrides.fetchPage ?? web.fetchPage,
    searcher: searcherOverride === undefined ? search.searcher : searcherOverride,
    gather: gather.store,
    reader: facts.reader,
    afterLookup: async (businessId) => void (await startSocialRead(gather.store, socialReads, businessId, "lookup")),
  });
  /** Facebook profile link → its picture, for the logo fallback. */
  const fbPictures: Record<string, string> = {};
  const identifyQueue = inlineIdentifyQueue({
    store: overrides.business ?? biz.store,
    fetchPage: overrides.fetchPage ?? web.fetchPage,
    identifier: ident.identifier,
    facebookPicture: async (link) => fbPictures[link] ?? null,
  });
  const app = await buildServer({
    sessionSecret: SECRET,
    deps: {
      identifies: identifyQueue,
      store: mem.store,
      mailer: mail.mailer,
      webUrl: WEB,
      tokenKey: TOKEN_KEY,
      meta: { client: meta.client, appId: "app-1", configId: "config-1", graphVersion: "v21.0" },
      now: clock,
      business: biz.store,
      lookups: queue,
      fetchPage: web.fetchPage,
      setup: setup.store,
      setups: setupQueue,
      teamMembers: [{ email: TEAM_EMAIL, role: "admin" }],
      deployEnv: "staging",
      teamWebUrl: "http://team.test",
      team: memoryTeamStore(mem, biz, clock, gather),
      gather: gather.store,
      metaReads,
      socialReads,
      planRuns: planRuns.store,
      planRunQueue,
      journal: journal.store,
      sites: sites.store,
      ...depOverrides,
    },
  });
  return {
    app,
    mem,
    biz,
    web,
    search: search.state,
    identify: ident.state,
    fbPictures,
    /** Waits for lookups and setups started so far to finish. */
    idle: async () => {
      await identifyQueue.idle();
      await queue.idle();
      await setupQueue.idle();
      await metaReads.idle();
      await socialReads.idle();
      await planRunQueue.idle();
    },
    planRuns,
    agents,
    journal,
    sites,
    setup: setup.rows,
    gather,
    factReader: facts.state,
    metaReadIds: metaReads.ids,
    social: social.state,
    socialReadIds: socialReads.ids,
    setupJobs: setupQueue.jobs,
    sent: mail.sent,
    readyEmails: mail.ready,
    mail: mail.state,
    meta: meta.state,
    now: clock,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

/** The token from the last emailed link. */
export function tokenFrom(link: string): string {
  return new URL(link).searchParams.get("token") ?? "";
}

/** "name=value" for the Cookie header, taken from a Set-Cookie header. */
export function cookieFrom(setCookie: string | string[] | undefined): string {
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (first ?? "").split(";")[0] ?? "";
}

/** In-memory SiteStore with the same rules as the Prisma one. */
export function memorySiteStore(biz: ReturnType<typeof memoryBusinessStore>) {
  const stores: DataStoreRecord[] = [];
  const sessions: SiteSessionRecord[] = [];
  const events = new Map<string, SiteEventRecord[]>();
  const chunks = new Map<string, { seq: number; data: Buffer }[]>();
  let seq = 0;
  const businessName = async (id: string | null) => {
    if (!id) return null;
    for (const u of biz.businesses.values()) if (u.id === id) return u.name;
    return null;
  };
  const store: SiteStore = {
    async createStore(input) {
      const t = new Date();
      const s: DataStoreRecord = { id: `ds${++seq}`, ...input, businessName: await businessName(input.businessId), status: "active", createdAt: t, updatedAt: t };
      stores.unshift(s);
      return { ...s };
    },
    async updateStore(id, patch) {
      const s = stores.find((x) => x.id === id);
      if (!s) return null;
      Object.assign(s, patch);
      if (patch.businessId !== undefined) s.businessName = await businessName(patch.businessId);
      return { ...s };
    },
    async getStore(id) {
      const s = stores.find((x) => x.id === id);
      return s ? { ...s } : null;
    },
    async findByKey(key) {
      const s = stores.find((x) => x.key === key);
      return s ? { ...s } : null;
    },
    async listStores(now) {
      const since = now.getTime() - 7 * 24 * 60 * 60 * 1000;
      return stores.map((s) => {
        const mine = sessions.filter((x) => x.dataStoreId === s.id);
        const last = mine.map((x) => x.lastSeenAt).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
        return { ...s, sessions7d: mine.filter((x) => x.startedAt.getTime() >= since).length, lastSeenAt: last };
      });
    },
    async businessExists(id) {
      const name = await businessName(id);
      return name === null ? null : { name };
    },
    async listSessions(storeId, { skip, take }) {
      return sessions
        .filter((x) => x.dataStoreId === storeId)
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .slice(skip, skip + take);
    },
    async getSession(storeId, sessionId) {
      const s = sessions.find((x) => x.id === sessionId && x.dataStoreId === storeId);
      return s ? { session: { ...s }, events: [...(events.get(s.id) ?? [])].sort((a, b) => a.at.getTime() - b.at.getTime()) } : null;
    },
    async recordingChunks(sessionId) {
      return [...(chunks.get(sessionId) ?? [])].sort((a, b) => a.seq - b.seq).map((c) => c.data);
    },
    async recordBatch({ storeId, session: si, sampleRate, events: evs, counts, recording, now, random }) {
      let s = sessions.find((x) => x.dataStoreId === storeId && x.clientId === si.clientId);
      if (!s) {
        s = {
          id: `ss${++seq}`, dataStoreId: storeId, clientId: si.clientId, visitorId: si.visitorId, startedAt: si.startedAt, lastSeenAt: now,
          entryUrl: si.entryUrl, referrer: si.referrer, attribution: si.attribution, device: si.device.device, browser: si.device.browser,
          os: si.device.os, viewportWidth: si.viewportWidth, viewportHeight: si.viewportHeight, language: si.language, timezone: si.timezone,
          country: si.country, pageViews: 0, clicks: 0, rageClicks: 0, errors: 0, maxScrollPct: 0, conversions: 0,
          recorded: random() * 100 < sampleRate, recordingBytes: 0,
        };
        sessions.push(s);
      }
      const list = events.get(s.id) ?? [];
      for (const e of evs) {
        list.push({
          id: `se${++seq}`, type: e.type, at: new Date(e.at), path: e.path,
          name: "name" in e ? (e.name ?? null) : null, target: "target" in e ? (e.target ?? null) : null,
          text: "text" in e ? (e.text ?? null) : null, x: "x" in e ? (e.x ?? null) : null, y: "y" in e ? (e.y ?? null) : null,
          value: "value" in e ? e.value : null, conversion: e.type === "custom" ? Boolean(e.conversion) : false,
          props: "props" in e ? (e.props ?? null) : null,
        });
      }
      events.set(s.id, list);
      let record = s.recorded && s.recordingBytes < SESSION_RECORDING_CAP_BYTES;
      if (record && recording) {
        const c = packChunk(recording.events);
        const mine = chunks.get(s.id) ?? [];
        if (s.recordingBytes + c.data.length > SESSION_RECORDING_CAP_BYTES) record = false;
        else if (!mine.some((x) => x.seq === recording.seq)) {
          mine.push({ seq: recording.seq, data: c.data });
          s.recordingBytes += c.data.length;
        }
        chunks.set(s.id, mine);
      }
      s.lastSeenAt = now;
      s.pageViews += counts.pageViews;
      s.clicks += counts.clicks;
      s.rageClicks += counts.rageClicks;
      s.errors += counts.errors;
      s.conversions += counts.conversions;
      s.maxScrollPct = Math.max(s.maxScrollPct, counts.maxScrollPct);
      return { sessionId: s.id, record };
    },
  };
  return { store, stores, sessions, events, chunks };
}
