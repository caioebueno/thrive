import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { FastifyBaseLogger } from "fastify";
import { ApiError } from "../lib/errors.js";
import { runSetup, SETUP_QUEUE, type SetupDeps, type SetupJob, type SetupQueue } from "./setup.worker.js";
import { LOOKUP_QUEUE, runLookup, type LookupDeps, type LookupJob, type LookupQueue } from "./lookup.worker.js";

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
