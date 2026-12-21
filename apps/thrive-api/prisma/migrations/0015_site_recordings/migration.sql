-- Site recordings: data stores the team makes for customers, and the visits, events and screen recordings their sites send.

-- CreateEnum
CREATE TYPE "DataStoreStatus" AS ENUM ('active', 'paused');

-- CreateEnum
CREATE TYPE "SiteDevice" AS ENUM ('desktop', 'tablet', 'mobile');

-- CreateEnum
CREATE TYPE "SiteEventType" AS ENUM ('page_view', 'click', 'rage_click', 'scroll', 'form_submit', 'custom', 'error');

-- CreateTable
CREATE TABLE "DataStore" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "businessId" TEXT,
    "allowedDomains" TEXT[],
    "status" "DataStoreStatus" NOT NULL DEFAULT 'active',
    "sampleRate" INTEGER NOT NULL DEFAULT 100,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataStore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteSession" (
    "id" TEXT NOT NULL,
    "dataStoreId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "entryUrl" TEXT NOT NULL,
    "referrer" TEXT,
    "utmSource" TEXT,
    "utmMedium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "utmTerm" TEXT,
    "adClickSource" TEXT,
    "adClickId" TEXT,
    "device" "SiteDevice" NOT NULL DEFAULT 'desktop',
    "browser" TEXT,
    "os" TEXT,
    "viewportWidth" INTEGER,
    "viewportHeight" INTEGER,
    "language" TEXT,
    "timezone" TEXT,
    "country" TEXT,
    "pageViews" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "rageClicks" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "maxScrollPct" INTEGER NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "recorded" BOOLEAN NOT NULL DEFAULT false,
    "recordingBytes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteEvent" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "type" "SiteEventType" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "path" TEXT NOT NULL,
    "name" TEXT,
    "target" TEXT,
    "text" TEXT,
    "x" INTEGER,
    "y" INTEGER,
    "value" INTEGER,
    "conversion" BOOLEAN NOT NULL DEFAULT false,
    "props" JSONB,

    CONSTRAINT "SiteEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordingChunk" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "eventCount" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "RecordingChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DataStore_key_key" ON "DataStore"("key");

-- CreateIndex
CREATE INDEX "DataStore_businessId_idx" ON "DataStore"("businessId");

-- CreateIndex
CREATE INDEX "SiteSession_dataStoreId_startedAt_idx" ON "SiteSession"("dataStoreId", "startedAt");

-- CreateIndex
CREATE INDEX "SiteSession_dataStoreId_visitorId_idx" ON "SiteSession"("dataStoreId", "visitorId");

-- CreateIndex
CREATE UNIQUE INDEX "SiteSession_dataStoreId_clientId_key" ON "SiteSession"("dataStoreId", "clientId");

-- CreateIndex
CREATE INDEX "SiteEvent_sessionId_at_idx" ON "SiteEvent"("sessionId", "at");

-- CreateIndex
CREATE INDEX "SiteEvent_type_name_idx" ON "SiteEvent"("type", "name");

-- CreateIndex
CREATE UNIQUE INDEX "RecordingChunk_sessionId_seq_key" ON "RecordingChunk"("sessionId", "seq");

-- AddForeignKey
ALTER TABLE "DataStore" ADD CONSTRAINT "DataStore_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSession" ADD CONSTRAINT "SiteSession_dataStoreId_fkey" FOREIGN KEY ("dataStoreId") REFERENCES "DataStore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteEvent" ADD CONSTRAINT "SiteEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "SiteSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordingChunk" ADD CONSTRAINT "RecordingChunk_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "SiteSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

