import type { AppDeps } from "../src/deps.js";
import type { Mailer, SetupReadyEmail, SignInEmail } from "../src/lib/email.js";
import type { SetupPatch, SetupRecord, SetupStore } from "../src/lib/setupStore.js";
import { inlineSetupQueue } from "../src/jobs/setup.worker.js";
import type { Step } from "../src/lib/onboarding.js";
import type { MetaAdAccount, MetaClient, MetaPage } from "../src/lib/meta.js";
import type { AuthStore, ConnectionRecord, LinkRecord, MeRecord } from "../src/lib/store.js";
import { buildServer } from "../src/server.js";
import type { BudgetRecord, BusinessRecord, BusinessStore, LookupRecord, PlaceRecord } from "../src/lib/businessStore.js";
import type { Candidate } from "../src/lib/channels.js";
import type { PlaceSearcher, SearchInput, SearchUsage } from "../src/lib/placeSearch.js";
import type { FetchedPage, PageFetcher } from "../src/lib/safeFetch.js";
import { inlineQueue } from "../src/jobs/lookup.worker.js";
import { runCounts, type CompanyRow, type TeamStore } from "../src/lib/team.js";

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
        user = { id: `u${++seq}`, email, step: "connect_facebook", business: null };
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
  ...over,
});

export const page = (over: Partial<MetaPage> = {}): MetaPage => ({ id: "p1", name: "Thrive", followers: 2140, ...over });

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
  const support: { userId: string; reason: string; contact: string }[] = [];
  const budgets = new Map<string, BudgetRecord>();
  let seq = 0;
  const byBusiness = (id: string) => places.get(id) ?? places.set(id, []).get(id)!;
  const store: BusinessStore = {
    async getBusiness(userId) {
      return businesses.get(userId) ?? null;
    },
    async saveBusiness(userId, b) {
      const prev = businesses.get(userId);
      const next = { id: prev?.id ?? `b${++seq}`, userId, name: b.name, presence: b.presence };
      if (prev && (prev.name !== b.name || prev.presence !== b.presence)) places.set(prev.id, []);
      businesses.set(userId, next);
      return next;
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
      support.push(r);
      return { id: `sr${support.length}` };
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
  return { store, businesses, lookups, places, support, budgets };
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
): TeamStore {
  const clearAll = (o: object) => Object.values(o).forEach((v) => v instanceof Map && v.clear());
  const resetData = async () => {
    const accounts = mem.users.size;
    clearAll(mem);
    clearAll(biz);
    return { accounts };
  };
  const row = (u: MeRecord): CompanyRow => {
    const b = biz.businesses.get(u.id) ?? null;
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
      const hit = matching(q).filter((r) => (filter === "done" ? r.step === "ready" : filter === "setup" ? r.step !== "ready" : true));
      if (sort === "name") hit.sort((a, b) => (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff"));
      else hit.reverse();
      return hit.slice(skip, skip + take);
    },
    async countCompanies(q) {
      const rows = matching(q);
      return { all: rows.length, done: rows.filter((r) => r.step === "ready").length };
    },
    async getCompany(userId) {
      const u = mem.users.get(userId);
      if (!u) return null;
      const b = biz.businesses.get(userId) ?? null;
      const runs = b ? [...biz.lookups.values()].filter((l) => l.businessId === b.id).reverse() : [];
      return {
        ...row(u),
        phone: null,
        presence: b?.presence ?? null,
        userNotes: null,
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
  const { searcher: searcherOverride, createPausedCampaign = false, ...depOverrides } = overrides;
  const setup = memorySetupStore();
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
  }, { held: true });
  const queue = inlineQueue({
    store: overrides.business ?? biz.store,
    fetchPage: overrides.fetchPage ?? web.fetchPage,
    searcher: searcherOverride === undefined ? search.searcher : searcherOverride,
  });
  const app = await buildServer({
    sessionSecret: SECRET,
    deps: {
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
      team: memoryTeamStore(mem, biz, clock),
      ...depOverrides,
    },
  });
  return {
    app,
    mem,
    biz,
    web,
    search: search.state,
    /** Waits for lookups and setups started so far to finish. */
    idle: async () => {
      await queue.idle();
      await setupQueue.idle();
    },
    setup: setup.rows,
    setupJobs: setupQueue.jobs,
    sent: mail.sent,
    readyEmails: mail.ready,
    mail: mail.state,
    meta: meta.state,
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
