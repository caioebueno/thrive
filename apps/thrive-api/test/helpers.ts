import type { AppDeps } from "../src/deps.js";
import type { Mailer, SignInEmail } from "../src/lib/email.js";
import type { Step } from "../src/lib/onboarding.js";
import type { MetaAdAccount, MetaClient, MetaPage } from "../src/lib/meta.js";
import type { AuthStore, ConnectionRecord, LinkRecord, MeRecord } from "../src/lib/store.js";
import { buildServer } from "../src/server.js";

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
      connections.set(userId, { ...c, adAccountId: null, pageId: null });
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
  const mailer: Mailer = {
    async sendSignInLink(e) {
      sent.push(e);
    },
  };
  return { mailer, sent };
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
    adAccounts: [account()] as MetaAdAccount[],
    pages: [page()] as MetaPage[],
    lastSpend: new Map<string, Date>(),
    exchangeError: null as Error | null,
    assetsError: null as Error | null,
    codes: [] as { code: string; redirectUri: string }[],
    revoked: [] as string[],
  };
  const client: MetaClient = {
    async exchangeCode(code, redirectUri) {
      state.codes.push({ code, redirectUri });
      if (state.exchangeError) throw state.exchangeError;
      return { token: `token-for-${code}`, expiresAt: null };
    },
    async me() {
      return { id: "meta-user-1", granted: state.granted, declined: [] };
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
    async revoke(token) {
      state.revoked.push(token);
    },
  };
  return { client, state };
}

export async function testApp(overrides: Partial<AppDeps> = {}) {
  let now = new Date("2026-12-16T12:00:00Z");
  const clock = () => now;
  const mem = memoryStore(clock);
  const mail = fakeMailer();
  const meta = fakeMeta();
  const app = await buildServer({
    sessionSecret: SECRET,
    deps: {
      store: mem.store,
      mailer: mail.mailer,
      webUrl: WEB,
      tokenKey: TOKEN_KEY,
      meta: { client: meta.client, appId: "app-1", configId: "config-1", graphVersion: "v21.0" },
      now: clock,
      ...overrides,
    },
  });
  return {
    app,
    mem,
    sent: mail.sent,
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
