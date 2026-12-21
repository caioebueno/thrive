import type { Mailer } from "./lib/email.js";
import type { MetaClient } from "./lib/meta.js";
import type { AuthStore } from "./lib/store.js";
import type { BusinessStore } from "./lib/businessStore.js";
import type { PageFetcher } from "./lib/safeFetch.js";
import type { LookupQueue } from "./jobs/lookup.worker.js";
import type { IdentifyQueue } from "./jobs/identify.worker.js";
import type { SetupQueue } from "./jobs/setup.worker.js";
import type { SetupStore } from "./lib/setupStore.js";
import type { DeployEnv, TeamMember } from "./lib/access.js";
import type { TeamStore } from "./lib/team.js";
import type { GatherStore } from "./lib/gather.js";
import type { MetaReadQueue } from "./jobs/metaRead.worker.js";
import type { SocialReadQueue } from "./jobs/socialRead.worker.js";
import type { PlanRunQueue } from "./agents/planRun.js";
import type { PlanRunStore } from "./agents/planStore.js";
import type { JournalStore } from "./journal/store.js";
import type { SiteStore } from "./lib/siteStore.js";

/** What the routes need from the outside world. server.ts builds the real ones; tests pass fakes. */
export interface AppDeps {
  store: AuthStore;
  /** null when RESEND_API_KEY isn't set: sending a link then fails with 503 not_configured. */
  mailer: Mailer | null;
  /** thrive-web's address. Emailed links and redirects point here, so the session cookie is set on the web app's domain. */
  webUrl: string;
  /** null when META_APP_ID, META_APP_SECRET or META_CONFIG_ID isn't set: Facebook routes then fail with 503 not_configured. */
  meta: { client: MetaClient; appId: string; configId: string; graphVersion: string } | null;
  /** 64 hex chars; encrypts Meta tokens at rest. */
  tokenKey: string;
  business: BusinessStore;
  /** Runs business lookups (BullMQ in production). */
  lookups: LookupQueue;
  /** Runs "Find your business" searches (BullMQ in production). */
  identifies: IdentifyQueue;
  /** Loads pages owners paste in "Add a place", refusing private addresses. */
  fetchPage: PageFetcher;
  setup: SetupStore;
  /** Runs setup after the budget step (BullMQ in production). */
  setups: SetupQueue;
  /** Thrive staff who may sign in to /team, with their role. Empty: nobody can. */
  teamMembers: TeamMember[];
  /** From DEPLOY_ENV. Decides whether the team admin may reset data. */
  deployEnv: DeployEnv;
  /** Origin of the thrive-team app, e.g. https://team.thrive.com. */
  teamWebUrl: string;
  team: TeamStore;
  /** Facts, assets, past ads and Meta reads. */
  gather: GatherStore;
  /** Runs Meta reads (BullMQ in production). */
  metaReads: MetaReadQueue;
  /** Runs social reads (BullMQ in production). */
  socialReads: SocialReadQueue;
  /** Ad-plan agent runs and their messages. */
  planRuns: PlanRunStore;
  /** Runs the ad-plan agents (BullMQ in production). */
  planRunQueue: PlanRunQueue;
  /** The owner's journal: entries and their For you actions. */
  journal: JournalStore;
  /** Data stores and the visits, events and screen recordings customer sites send them. */
  sites: SiteStore;
  now?: () => Date;
  /** 0 ≤ n < 1. Tests pin it to decide which visits get recorded. */
  random?: () => number;
}

declare module "fastify" {
  interface FastifyInstance {
    deps: AppDeps;
  }
}
