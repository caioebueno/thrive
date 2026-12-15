import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { pathToFileURL } from "node:url";
import { errorHandler } from "./lib/errors.js";
import { authRoutes } from "./routes/auth.js";
import { meRoutes } from "./routes/me.js";
import { facebookRoutes } from "./routes/facebook.js";
import { businessRoutes } from "./routes/business.js";
import { budgetRoutes } from "./routes/budget.js";
import { setupRoutes } from "./routes/setup.js";

export interface BuildOptions extends FastifyServerOptions {
  sessionSecret: string;
}

export async function buildServer(opts: BuildOptions): Promise<FastifyInstance> {
  const { sessionSecret, ...fastifyOpts } = opts;
  const app = Fastify(fastifyOpts);

  app.setErrorHandler(errorHandler);
  await app.register(cookie, { secret: sessionSecret });
  await app.register(rateLimit, { global: false });

  app.get("/health", async () => ({ ok: true }));

  await app.register(authRoutes);
  await app.register(meRoutes);
  await app.register(facebookRoutes);
  await app.register(businessRoutes);
  await app.register(budgetRoutes);
  await app.register(setupRoutes);

  return app;
}

async function main(): Promise<void> {
  const { env } = await import("./env.js");
  const e = env();
  const app = await buildServer({ sessionSecret: e.SESSION_SECRET, logger: true });
  await app.listen({ port: e.PORT, host: "0.0.0.0" });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
