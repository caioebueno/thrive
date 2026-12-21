import { gzipSync } from "node:zlib";
import { Prisma, type PrismaClient } from "@prisma/client";
import { SESSION_RECORDING_CAP_BYTES, type Attribution, type BatchCounts, type Device, type WireEvent } from "./sites.js";

export type DataStoreStatus = "active" | "paused";

export interface DataStoreRecord {
  id: string;
  key: string;
  name: string;
  businessId: string | null;
  businessName: string | null;
  allowedDomains: string[];
  status: DataStoreStatus;
  sampleRate: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface DataStoreRow extends DataStoreRecord {
  sessions7d: number;
  lastSeenAt: Date | null;
}

export interface SiteSessionRecord {
  id: string;
  dataStoreId: string;
  clientId: string;
  visitorId: string;
  startedAt: Date;
  lastSeenAt: Date;
  entryUrl: string;
  referrer: string | null;
  attribution: Attribution;
  device: Device["device"];
  browser: string | null;
  os: string | null;
  viewportWidth: number | null;
  viewportHeight: number | null;
  language: string | null;
  timezone: string | null;
  country: string | null;
  pageViews: number;
  clicks: number;
  rageClicks: number;
  errors: number;
  maxScrollPct: number;
  conversions: number;
  recorded: boolean;
  recordingBytes: number;
}

export interface SiteEventRecord {
  id: string;
  type: WireEvent["type"];
  at: Date;
  path: string;
  name: string | null;
  target: string | null;
  text: string | null;
  x: number | null;
  y: number | null;
  value: number | null;
  conversion: boolean;
  props: unknown;
}

/** A new visit, as the first batch describes it. */
export interface SessionInput {
  clientId: string;
  visitorId: string;
  startedAt: Date;
  entryUrl: string;
  referrer: string | null;
  attribution: Attribution;
  device: Device;
  viewportWidth: number | null;
  viewportHeight: number | null;
  language: string | null;
  timezone: string | null;
  country: string | null;
}

export interface BatchInput {
  storeId: string;
  session: SessionInput;
  /** Only read when the batch creates the session. */
  sampleRate: number;
  events: WireEvent[];
  counts: BatchCounts;
  recording: { seq: number; events: { timestamp: number }[] } | null;
  now: Date;
  /** 0 ≤ n < 1; picks whether a new session is recorded. */
  random: () => number;
}

export interface BatchResult {
  sessionId: string;
  /** Whether the recorder should keep sending recording chunks for this visit. */
  record: boolean;
}

export interface DataStoreInput {
  key: string;
  name: string;
  businessId: string | null;
  allowedDomains: string[];
  sampleRate: number;
  createdBy: string;
}

export type DataStorePatch = Partial<Pick<DataStoreRecord, "name" | "businessId" | "allowedDomains" | "status" | "sampleRate">>;

export interface SiteStore {
  createStore(input: DataStoreInput): Promise<DataStoreRecord>;
  updateStore(id: string, patch: DataStorePatch): Promise<DataStoreRecord | null>;
  getStore(id: string): Promise<DataStoreRecord | null>;
  findByKey(key: string): Promise<DataStoreRecord | null>;
  /** Every store, newest first, with visits in the 7 days before `now`. */
  listStores(now: Date): Promise<DataStoreRow[]>;
  /** Whether a business id exists, so a store can't point at nothing. */
  businessExists(businessId: string): Promise<{ name: string } | null>;
  listSessions(storeId: string, opts: { skip: number; take: number }): Promise<SiteSessionRecord[]>;
  getSession(storeId: string, sessionId: string): Promise<{ session: SiteSessionRecord; events: SiteEventRecord[] } | null>;
  /** The session's recording chunks, gzipped JSON arrays of rrweb events, in order. */
  recordingChunks(sessionId: string): Promise<Buffer[]>;
  /** Saves one batch from a site: makes the session on its first batch, adds events, bumps counters, keeps the chunk. */
  recordBatch(input: BatchInput): Promise<BatchResult>;
}

/** Gzips a recording slice; returns its bytes and the times of its first and last events. */
export function packChunk(events: { timestamp: number }[]): { data: Buffer; startedAt: Date; endedAt: Date } {
  const times = events.map((e) => e.timestamp).filter((t) => Number.isFinite(t));
  return {
    data: gzipSync(Buffer.from(JSON.stringify(events))),
    startedAt: new Date(times.length ? Math.min(...times) : 0),
    endedAt: new Date(times.length ? Math.max(...times) : 0),
  };
}

const STORE_SELECT = {
  id: true, key: true, name: true, businessId: true, allowedDomains: true, status: true, sampleRate: true,
  createdBy: true, createdAt: true, updatedAt: true, business: { select: { name: true } },
} as const;

type StoreRow = Prisma.DataStoreGetPayload<{ select: typeof STORE_SELECT }>;

const storeRecord = ({ business, ...s }: StoreRow): DataStoreRecord => ({ ...s, status: s.status as DataStoreStatus, businessName: business?.name ?? null });

type SessionRow = Prisma.SiteSessionGetPayload<object>;

function sessionRecord(s: SessionRow): SiteSessionRecord {
  return {
    id: s.id, dataStoreId: s.dataStoreId, clientId: s.clientId, visitorId: s.visitorId, startedAt: s.startedAt, lastSeenAt: s.lastSeenAt,
    entryUrl: s.entryUrl, referrer: s.referrer,
    attribution: {
      utmSource: s.utmSource, utmMedium: s.utmMedium, utmCampaign: s.utmCampaign, utmContent: s.utmContent, utmTerm: s.utmTerm,
      adClickSource: s.adClickSource as Attribution["adClickSource"], adClickId: s.adClickId,
    },
    device: s.device, browser: s.browser, os: s.os, viewportWidth: s.viewportWidth, viewportHeight: s.viewportHeight,
    language: s.language, timezone: s.timezone, country: s.country, pageViews: s.pageViews, clicks: s.clicks, rageClicks: s.rageClicks,
    errors: s.errors, maxScrollPct: s.maxScrollPct, conversions: s.conversions, recorded: s.recorded, recordingBytes: s.recordingBytes,
  };
}

export function prismaSiteStore(db: PrismaClient): SiteStore {
  return {
    async createStore(input) {
      return storeRecord(await db.dataStore.create({ data: input, select: STORE_SELECT }));
    },
    async updateStore(id, patch) {
      try {
        return storeRecord(await db.dataStore.update({ where: { id }, data: patch, select: STORE_SELECT }));
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") return null;
        throw err;
      }
    },
    async getStore(id) {
      const s = await db.dataStore.findUnique({ where: { id }, select: STORE_SELECT });
      return s ? storeRecord(s) : null;
    },
    async findByKey(key) {
      const s = await db.dataStore.findUnique({ where: { key }, select: STORE_SELECT });
      return s ? storeRecord(s) : null;
    },
    async listStores(now) {
      const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const rows = await db.dataStore.findMany({
        orderBy: { createdAt: "desc" },
        take: 500,
        select: {
          ...STORE_SELECT,
          _count: { select: { sessions: { where: { startedAt: { gte: since } } } } },
          sessions: { orderBy: { lastSeenAt: "desc" }, take: 1, select: { lastSeenAt: true } },
        },
      });
      return rows.map(({ _count, sessions, ...s }) => ({ ...storeRecord(s), sessions7d: _count.sessions, lastSeenAt: sessions[0]?.lastSeenAt ?? null }));
    },
    async businessExists(businessId) {
      return db.business.findUnique({ where: { id: businessId }, select: { name: true } });
    },
    async listSessions(storeId, { skip, take }) {
      const rows = await db.siteSession.findMany({ where: { dataStoreId: storeId }, orderBy: { startedAt: "desc" }, skip, take });
      return rows.map(sessionRecord);
    },
    async getSession(storeId, sessionId) {
      const s = await db.siteSession.findFirst({ where: { id: sessionId, dataStoreId: storeId } });
      if (!s) return null;
      const events = await db.siteEvent.findMany({ where: { sessionId }, orderBy: { at: "asc" }, take: 5000 });
      return { session: sessionRecord(s), events: events.map((e) => ({ ...e, type: e.type as WireEvent["type"] })) };
    },
    async recordingChunks(sessionId) {
      const rows = await db.recordingChunk.findMany({ where: { sessionId }, orderBy: { seq: "asc" }, select: { data: true } });
      return rows.map((r) => Buffer.from(r.data));
    },
    async recordBatch({ storeId, session: si, sampleRate, events, counts, recording, now, random }) {
      // A retried or parallel first batch lands on the same row thanks to the (store, clientId) key.
      const created = await db.siteSession.upsert({
        where: { dataStoreId_clientId: { dataStoreId: storeId, clientId: si.clientId } },
        update: {},
        create: {
          dataStoreId: storeId, clientId: si.clientId, visitorId: si.visitorId, startedAt: si.startedAt, lastSeenAt: now,
          entryUrl: si.entryUrl, referrer: si.referrer, ...si.attribution, device: si.device.device, browser: si.device.browser,
          os: si.device.os, viewportWidth: si.viewportWidth, viewportHeight: si.viewportHeight, language: si.language,
          timezone: si.timezone, country: si.country, recorded: random() * 100 < sampleRate,
        },
        select: { id: true, recorded: true, recordingBytes: true, maxScrollPct: true },
      });
      const sessionId = created.id;
      let record = created.recorded && created.recordingBytes < SESSION_RECORDING_CAP_BYTES;
      let addBytes = 0;
      await db.$transaction(async (tx) => {
        if (events.length) {
          await tx.siteEvent.createMany({
            data: events.map((e) => ({
              sessionId, type: e.type, at: new Date(e.at), path: e.path,
              name: "name" in e ? (e.name ?? null) : null,
              target: "target" in e ? (e.target ?? null) : null,
              text: "text" in e ? (e.text ?? null) : null,
              x: "x" in e ? (e.x ?? null) : null,
              y: "y" in e ? (e.y ?? null) : null,
              value: "value" in e ? e.value : null,
              conversion: e.type === "custom" ? Boolean(e.conversion) : false,
              props: "props" in e && e.props ? (e.props as Prisma.InputJsonValue) : Prisma.JsonNull,
            })),
          });
        }
        if (record && recording) {
          const chunk = packChunk(recording.events);
          if (created.recordingBytes + chunk.data.length > SESSION_RECORDING_CAP_BYTES) {
            record = false;
          } else {
            const r = await tx.recordingChunk.createMany({
              data: [{ sessionId, seq: recording.seq, startedAt: chunk.startedAt, endedAt: chunk.endedAt, eventCount: recording.events.length, bytes: chunk.data.length, data: new Uint8Array(chunk.data) }],
              skipDuplicates: true,
            });
            if (r.count) addBytes = chunk.data.length;
          }
        }
        await tx.siteSession.update({
          where: { id: sessionId },
          data: {
            lastSeenAt: now,
            pageViews: { increment: counts.pageViews },
            clicks: { increment: counts.clicks },
            rageClicks: { increment: counts.rageClicks },
            errors: { increment: counts.errors },
            conversions: { increment: counts.conversions },
            recordingBytes: { increment: addBytes },
            ...(counts.maxScrollPct > created.maxScrollPct ? { maxScrollPct: counts.maxScrollPct } : {}),
          },
        });
      });
      return { sessionId, record };
    },
  };
}
