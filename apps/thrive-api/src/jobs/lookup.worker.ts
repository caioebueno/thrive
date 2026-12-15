// BullMQ worker for queue "lookup": finds where a business sells online.
// TODO: create Worker("lookup", processor, { connection: new Redis(env().REDIS_URL, { maxRetriesPerRequest: null }) })
// TODO: processor: mark Lookup running -> search (Anthropic + web) using name, phone (libphonenumber-js), notes
//       -> write Place rows -> status found | nothing_found | failed
export const LOOKUP_QUEUE = "lookup";

export interface LookupJob {
  lookupId: string;
  businessId: string;
}
