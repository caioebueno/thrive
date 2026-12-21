import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { pathToFileURL } from "node:url";
import type { AppDeps } from "./deps.js";
import { errorHandler } from "./lib/errors.js";
import { authRoutes } from "./routes/auth.js";
import { meRoutes } from "./routes/me.js";
import { facebookRoutes } from "./routes/facebook.js";
import { businessRoutes } from "./routes/business.js";
import { budgetRoutes } from "./routes/budget.js";
import { setupRoutes } from "./routes/setup.js";
import { settingsRoutes } from "./routes/settings.js";
import { teamRoutes } from "./routes/team.js";
import { journalRoutes } from "./routes/journal.js";
import { collectRoutes } from "./routes/collect.js";
import { dataStoreRoutes } from "./routes/dataStores.js";
import { teamRoster } from "./lib/access.js";

export interface BuildOptions extends FastifyServerOptions {
  sessionSecret: string;
  deps: AppDeps;
}

export async function buildServer(opts: BuildOptions): Promise<FastifyInstance> {
  const { sessionSecret, deps, ...fastifyOpts } = opts;
  // trustProxy: requests arrive through Railway's proxy (and Vercel's rewrite), so req.ip comes from X-Forwarded-For.
  const app = Fastify({ trustProxy: true, ...fastifyOpts });

  app.decorate("deps", deps);
  app.setErrorHandler(errorHandler);
  await app.register(cookie, { secret: sessionSecret });
  await app.register(rateLimit, { global: false });

  app.get("/health", async () => ({ ok: true }));

  await app.register(
    async (v1) => {
      await v1.register(authRoutes);
      await v1.register(meRoutes);
      await v1.register(facebookRoutes);
      await v1.register(businessRoutes);
      await v1.register(budgetRoutes);
      await v1.register(setupRoutes);
      await v1.register(settingsRoutes);
      await v1.register(journalRoutes);
      await v1.register(teamRoutes);
      await v1.register(dataStoreRoutes);
      await v1.register(collectRoutes);
    },
    { prefix: "/v1" },
  );

  return app;
}

async function main(): Promise<void> {
  const { env } = await import("./env.js");
  const { PrismaClient } = await import("@prisma/client");
  const { prismaStore } = await import("./lib/store.js");
  const { resendMailer } = await import("./lib/email.js");
  const { graphClient } = await import("./lib/meta.js");
  const { prismaBusinessStore } = await import("./lib/businessStore.js");
  const { safeFetcher } = await import("./lib/safeFetch.js");
  const { claudeSearcher } = await import("./lib/placeSearch.js");
  const { startIdentifyWorker, startLookupWorker, startSetupWorker, startMetaReadWorker, startSocialReadWorker, startPlanRunWorker } = await import("./jobs/queue.js");
  const { startSocialRead, DEFAULT_SOCIAL_LIMITS } = await import("./jobs/socialRead.worker.js");
  const { scrapeCreatorsSource } = await import("./lib/scrapeCreators.js");
  const { claudeSocialThemes } = await import("./lib/socialThemes.js");
  const { prismaGatherStore } = await import("./lib/gather.js");
  const { claudeFactReader } = await import("./lib/factReader.js");
  const { startMetaRead } = await import("./jobs/metaRead.worker.js");
  const { prismaSetupStore } = await import("./lib/setupStore.js");
  const { prismaTeamStore } = await import("./lib/team.js");
  const { prismaSiteStore } = await import("./lib/siteStore.js");
  const e = env();
  const db = new PrismaClient();
  const business = prismaBusinessStore(db);
  const fetchPage = safeFetcher();
  const gather = prismaGatherStore(db);
  let searcher = null;
  let identifier = null;
  let reader = null;
  let themes = null;
  let agentModel = null;
  if (e.ANTHROPIC_API_KEY) {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const anthropic = new Anthropic({ apiKey: e.ANTHROPIC_API_KEY });
    searcher = claudeSearcher(anthropic);
    const { claudeIdentifier } = await import("./lib/identify.js");
    identifier = claudeIdentifier(anthropic);
    reader = claudeFactReader(anthropic);
    themes = claudeSocialThemes(anthropic);
    const { claudeAgentModel } = await import("./agents/runner.js");
    agentModel = claudeAgentModel(anthropic);
  }
  const { DEFAULT_LIMITS } = await import("./lib/crawl.js");
  const limits = { ...DEFAULT_LIMITS, costCapMicros: Math.round(e.LOOKUP_COST_CAP_USD * 1e6) };
  const socialReads = startSocialReadWorker(e.REDIS_URL, {
    gather,
    business,
    source: e.SCRAPECREATORS_API_KEY ? scrapeCreatorsSource(e.SCRAPECREATORS_API_KEY) : null,
    themes,
    limits: { ...DEFAULT_SOCIAL_LIMITS, creditCap: e.SOCIAL_READ_CREDIT_CAP },
  });
  const lookups = startLookupWorker(e.REDIS_URL, {
    store: business,
    fetchPage,
    searcher,
    limits,
    gather,
    reader,
    // Social accounts it found are read in depth next, when the scraper is set up.
    afterLookup: e.SCRAPECREATORS_API_KEY ? async (businessId) => void (await startSocialRead(gather, socialReads, businessId, "lookup")) : undefined,
  });
  const { graphFacebookPicture } = await import("./lib/identify.js");
  const identifies = startIdentifyWorker(e.REDIS_URL, { store: business, fetchPage, identifier, facebookPicture: graphFacebookPicture() });
  const store = prismaStore(db);
  const mailer = e.RESEND_API_KEY ? resendMailer(e.RESEND_API_KEY, e.EMAIL_FROM) : null;
  const metaClient =
    e.META_APP_ID && e.META_APP_SECRET
      ? graphClient({ appId: e.META_APP_ID, appSecret: e.META_APP_SECRET, version: e.META_GRAPH_VERSION })
      : null;
  const webUrl = e.WEB_URL.replace(/\/$/, "");
  const setup = prismaSetupStore(db);
  const { prismaPlanRunStore } = await import("./agents/planStore.js");
  const planRuns = prismaPlanRunStore(db);
  const { prismaJournalStore } = await import("./journal/store.js");
  const journal = prismaJournalStore(db);
  const planRunQueue = startPlanRunWorker(e.REDIS_URL, {
    runs: planRuns,
    business,
    gather,
    journal,
    adLibrary: e.SCRAPECREATORS_API_KEY ? (await import("./lib/adLibrary.js")).scrapeCreatorsAdLibrary(e.SCRAPECREATORS_API_KEY) : null,
    model: agentModel,
    costCapMicros: Math.round(e.PLAN_RUN_COST_CAP_USD * 1e6),
  });
  const { startPlanRun } = await import("./agents/planRun.js");
  const metaReads = startMetaReadWorker(e.REDIS_URL, {
    gather,
    auth: store,
    business,
    meta: metaClient,
    tokenKey: e.TOKEN_ENC_KEY,
    // After setup, the agents write the owner's first plan once their Meta history is in.
    afterRead: async (businessId, trigger) => {
      if (trigger === "setup") await startPlanRun(planRuns, planRunQueue, businessId, "setup");
    },
  });
  const setups = startSetupWorker(e.REDIS_URL, {
    setup,
    auth: store,
    business,
    meta: metaClient,
    tokenKey: e.TOKEN_ENC_KEY,
    mailer,
    webUrl,
    createPausedCampaign: e.SETUP_CREATE_PAUSED_CAMPAIGN,
    readMeta: async (userId) => {
      const b = await business.getBusiness(userId);
      if (b) await startMetaRead(gather, metaReads, b.id, "setup");
    },
  });
  const app = await buildServer({
    sessionSecret: e.SESSION_SECRET,
    logger: true,
    deps: {
      store,
      mailer,
      webUrl,
      setup,
      setups,
      teamMembers: teamRoster(e.TEAM_ADMIN_EMAIL),
      deployEnv: e.DEPLOY_ENV,
      teamWebUrl: e.TEAM_WEB_URL.replace(/\/$/, ""),
      team: prismaTeamStore(db),
      gather,
      metaReads,
      socialReads,
      planRuns,
      journal,
      sites: prismaSiteStore(db),
      planRunQueue,
      tokenKey: e.TOKEN_ENC_KEY,
      business,
      lookups,
      identifies,
      fetchPage,
      meta:
        metaClient && e.META_APP_ID && e.META_CONFIG_ID
          ? {
              client: metaClient,
              appId: e.META_APP_ID,
              configId: e.META_CONFIG_ID,
              graphVersion: e.META_GRAPH_VERSION,
            }
          : null,
    },
  });
  lookups.attachLogger(app.log);
  identifies.attachLogger(app.log);
  setups.attachLogger(app.log);
  metaReads.attachLogger(app.log);
  socialReads.attachLogger(app.log);
  planRunQueue.attachLogger(app.log);
  app.addHook("onClose", async () => {
    await lookups.close();
    await identifies.close();
    await setups.close();
    await metaReads.close();
    await socialReads.close();
    await planRunQueue.close();
    await db.$disconnect();
  });
  await app.listen({ port: e.PORT, host: "0.0.0.0" });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
