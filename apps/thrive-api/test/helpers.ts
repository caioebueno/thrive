import type { AppDeps } from "../src/deps.js";
import type { Mailer, SignInEmail } from "../src/lib/email.js";
import type { Step } from "../src/lib/onboarding.js";
import type { AuthStore, LinkRecord, MeRecord } from "../src/lib/store.js";
import { buildServer } from "../src/server.js";

export const SECRET = "test-session-secret-at-least-32-chars-long";
export const WEB = "https://web.test";

interface MemLink extends LinkRecord {
  tokenHash: string;
  createdAt: Date;
}

/** In-memory AuthStore with the same rules as the Prisma one. */
export function memoryStore(clock: () => Date) {
  const links: MemLink[] = [];
  const users = new Map<string, MeRecord>();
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
  };
  return { store, links, users, setStep: (id: string, step: Step) => void (users.get(id)!.step = step) };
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

export async function testApp(overrides: Partial<AppDeps> = {}) {
  let now = new Date("2026-12-16T12:00:00Z");
  const clock = () => now;
  const mem = memoryStore(clock);
  const mail = fakeMailer();
  const app = await buildServer({
    sessionSecret: SECRET,
    deps: { store: mem.store, mailer: mail.mailer, webUrl: WEB, now: clock, ...overrides },
  });
  return {
    app,
    mem,
    sent: mail.sent,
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
