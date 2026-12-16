import type { Mailer } from "./lib/email.js";
import type { AuthStore } from "./lib/store.js";

/** What the routes need from the outside world. server.ts builds the real ones; tests pass fakes. */
export interface AppDeps {
  store: AuthStore;
  /** null when RESEND_API_KEY isn't set: sending a link then fails with 503 not_configured. */
  mailer: Mailer | null;
  /** thrive-web's address. Emailed links and redirects point here, so the session cookie is set on the web app's domain. */
  webUrl: string;
  now?: () => Date;
}

declare module "fastify" {
  interface FastifyInstance {
    deps: AppDeps;
  }
}
