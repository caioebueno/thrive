import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { FastifyBaseLogger } from "fastify";
import { ApiError } from "../lib/errors.js";
import { runSetup, SETUP_QUEUE, type SetupDeps, type SetupJob, type SetupQueue } from "./setup.worker.js";
import { IDENTIFY_QUEUE, runIdentify, type IdentifyDeps, type IdentifyJob, type IdentifyQueue } from "./identify.worker.js";
import { LOOKUP_QUEUE, runLookup, type LookupDeps, type LookupJob, type LookupQueue } from "./lookup.worker.js";
import { SOCIAL_READ_QUEUE, runSocialRead, type SocialReadDeps, type SocialReadJob, type SocialReadQueue } from "./socialRead.worker.js";
import { PLAN_RUN_QUEUE, runPlanRun, type PlanRunDeps, type PlanRunJob, type PlanRunQueue } from "../agents/planRun.js";
import { META_READ_QUEUE, runMetaRead, type MetaReadDeps, type MetaReadJob, type MetaReadQueue } from "./metaRead.worker.js";

/** Lookups running at once in this process. Each mostly waits on Claude and page loads. */
const CONCURRENCY = 4;

/** BullMQ queue plus a worker in the API process, so lookups survive a restart and need no extra service. */
export function startLookupWorker(redisUrl: string, deps: LookupDeps) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<LookupJob>(LOOKUP_QUEUE, { connection });
  const worker = new Worker<LookupJob>(LOOKUP_QUEUE, async (job) => runLookup(deps, job.data.lookupId), {
    connection,
    concurrency: CONCURRENCY,
    // Claude with web search can take a minute or two; don't hand the job to another worker meanwhile.
    lockDuration: 5 * 60_000,
  });
  const api: LookupQueue & { close(): Promise<void>; attachLogger(log: FastifyBaseLogger): void } = {
    async enqueue(lookupId) {
      // Without Redis, add() would wait forever; answer the owner instead.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ApiError(503, "queue_unavailable", "We couldn’t start looking you up. Try again in a minute.")),
          5000,
        );
      });
      try {
        await Promise.race([
          queue.add("lookup", { lookupId }, { jobId: lookupId, attempts: 2, removeOnComplete: 1000, removeOnFail: 1000 }),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    attachLogger(log) {
      deps.log = log;
      worker.on("failed", (job, err) => log.error({ err, lookupId: job?.data.lookupId }, "lookup job failed"));
    },
    async close() {
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
  return api;
}

/** "Find your business" searches on BullMQ, with their worker in the API process like lookups. */
export function startIdentifyWorker(redisUrl: string, deps: IdentifyDeps) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<IdentifyJob>(IDENTIFY_QUEUE, { connection });
  const worker = new Worker<IdentifyJob>(IDENTIFY_QUEUE, async (job) => runIdentify(deps, job.data.identifyId), {
    connection,
    concurrency: CONCURRENCY,
    lockDuration: 2 * 60_000,
  });
  const api: IdentifyQueue & { close(): Promise<void>; attachLogger(log: FastifyBaseLogger): void } = {
    async enqueue(identifyId) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ApiError(503, "queue_unavailable", "We couldn’t start looking you up. Try again in a minute.")),
          5000,
        );
      });
      try {
        await Promise.race([
          queue.add("identify", { identifyId }, { jobId: identifyId, attempts: 1, removeOnComplete: 1000, removeOnFail: 1000 }),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    attachLogger(log) {
      deps.log = log;
      worker.on("failed", (job, err) => log.error({ err, identifyId: job?.data.identifyId }, "identify job failed"));
    },
    async close() {
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
  return api;
}

/** Setup on BullMQ, with its worker in the API process like lookups. */
export function startSetupWorker(redisUrl: string, deps: SetupDeps) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<SetupJob>(SETUP_QUEUE, { connection });
  const worker = new Worker<SetupJob>(SETUP_QUEUE, async (job) => runSetup(deps, job.data), { connection, concurrency: 4 });
  const api: SetupQueue & { close(): Promise<void>; attachLogger(log: FastifyBaseLogger): void } = {
    async enqueue(job) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("setup queue unavailable")), 5000);
      });
      try {
        // One job per attempt; runSetup handles its own failures, so BullMQ never retries it.
        await Promise.race([
          queue.add("setup", job, { jobId: `${job.setupId}-${job.attempt}`, removeOnComplete: 1000, removeOnFail: 1000 }),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    attachLogger(log) {
      deps.log = log;
      worker.on("failed", (job, err) => log.error({ err, setupId: job?.data.setupId }, "setup job failed"));
    },
    async close() {
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
  return api;
}

/** Meta reads on BullMQ, with the worker in the API process. Two at a time: each pages through Graph slowly. */
export function startMetaReadWorker(redisUrl: string, deps: MetaReadDeps) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<MetaReadJob>(META_READ_QUEUE, { connection });
  const worker = new Worker<MetaReadJob>(META_READ_QUEUE, async (job) => runMetaRead(deps, job.data.metaReadId), {
    connection,
    concurrency: 2,
    // A big account's history can take several minutes.
    lockDuration: 15 * 60_000,
  });
  const api: MetaReadQueue & { close(): Promise<void>; attachLogger(log: FastifyBaseLogger): void } = {
    async enqueue(metaReadId) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiError(503, "queue_unavailable", "Couldn’t start the Meta read. Try again in a minute.")), 5000);
      });
      try {
        // runMetaRead records its own failures, so BullMQ never retries it.
        await Promise.race([queue.add("meta-read", { metaReadId }, { jobId: metaReadId, removeOnComplete: 1000, removeOnFail: 1000 }), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    attachLogger(log) {
      deps.log = log;
      worker.on("failed", (job, err) => log.error({ err, metaReadId: job?.data.metaReadId }, "meta read job failed"));
    },
    async close() {
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
  return api;
}

/** Social reads on BullMQ, with the worker in the API process. Two at a time: each pages through many posts. */
export function startSocialReadWorker(redisUrl: string, deps: SocialReadDeps) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<SocialReadJob>(SOCIAL_READ_QUEUE, { connection });
  const worker = new Worker<SocialReadJob>(SOCIAL_READ_QUEUE, async (job) => runSocialRead(deps, job.data.socialReadId), {
    connection,
    concurrency: 2,
    lockDuration: 20 * 60_000,
  });
  const api: SocialReadQueue & { close(): Promise<void>; attachLogger(log: FastifyBaseLogger): void } = {
    async enqueue(socialReadId) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiError(503, "queue_unavailable", "Couldn’t start the social read. Try again in a minute.")), 5000);
      });
      try {
        // runSocialRead records its own failures, so BullMQ never retries it (a retry would spend credits again).
        await Promise.race([queue.add("social-read", { socialReadId }, { jobId: socialReadId, removeOnComplete: 1000, removeOnFail: 1000 }), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    attachLogger(log) {
      deps.log = log;
      worker.on("failed", (job, err) => log.error({ err, socialReadId: job?.data.socialReadId }, "social read job failed"));
    },
    async close() {
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
  return api;
}

/** Plan runs on BullMQ, with the worker in the API process. Two at a time: each makes about 20 model calls. */
export function startPlanRunWorker(redisUrl: string, deps: PlanRunDeps) {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = new Queue<PlanRunJob>(PLAN_RUN_QUEUE, { connection });
  const worker = new Worker<PlanRunJob>(PLAN_RUN_QUEUE, async (job) => runPlanRun(deps, job.data.planRunId), {
    connection,
    concurrency: 2,
    // A run takes several minutes: 13 agents, some of them searching the web.
    lockDuration: 30 * 60_000,
  });
  const api: PlanRunQueue & { close(): Promise<void>; attachLogger(log: FastifyBaseLogger): void } = {
    async enqueue(planRunId) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiError(503, "queue_unavailable", "Couldn’t start the run. Try again in a minute.")), 5000);
      });
      try {
        // runPlanRun records its own failures, so BullMQ never retries it (a retry would pay for every agent again).
        await Promise.race([queue.add("plan-run", { planRunId }, { jobId: planRunId, removeOnComplete: 1000, removeOnFail: 1000 }), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    attachLogger(log) {
      deps.log = log;
      worker.on("failed", (job, err) => log.error({ err, planRunId: job?.data.planRunId }, "plan run job failed"));
    },
    async close() {
      await worker.close();
      await queue.close();
      await connection.quit();
    },
  };
  return api;
}
