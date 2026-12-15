import type { FastifyPluginAsync } from "fastify";

// TODO: POST /business                -> { name, phone? } save business, enqueue lookup
// TODO: GET  /business/lookup         -> latest Lookup status + Places ("Where you sell" / "nothing found")
// TODO: POST /business/lookup/retry   { notes } -> "What did we miss?" re-runs the search with the owner's notes
// TODO: POST /business/places/confirm -> confirm places, advance to budget
// TODO: POST /support-requests        { channel, contact, note? } -> "Have someone from Thrive reach out"
export const businessRoutes: FastifyPluginAsync = async (_app) => {};
