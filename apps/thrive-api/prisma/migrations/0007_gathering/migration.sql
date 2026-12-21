-- CreateEnum
CREATE TYPE "FactSource" AS ENUM ('owner', 'crawl', 'meta');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('photo', 'video', 'logo');

-- CreateEnum
CREATE TYPE "MetaReadStatus" AS ENUM ('queued', 'running', 'done', 'failed');

-- CreateTable
CREATE TABLE "Fact" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "confidence" "Confidence" NOT NULL DEFAULT 'medium',
    "source" "FactSource" NOT NULL,
    "sourceUrl" TEXT,
    "evidence" TEXT,
    "lookupId" TEXT,
    "metaReadId" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacedAt" TIMESTAMP(3),

    CONSTRAINT "Fact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "url" TEXT NOT NULL,
    "pageUrl" TEXT,
    "description" TEXT,
    "source" "FactSource" NOT NULL,
    "lookupId" TEXT,
    "metaReadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaRead" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "status" "MetaReadStatus" NOT NULL DEFAULT 'queued',
    "trigger" TEXT NOT NULL,
    "adAccounts" INTEGER,
    "ads" INTEGER,
    "monthRows" INTEGER,
    "stoppedBy" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaRead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PastAd" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "metaReadId" TEXT NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "adAccountName" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "campaignName" TEXT NOT NULL,
    "adsetId" TEXT NOT NULL,
    "adsetName" TEXT NOT NULL,
    "adId" TEXT NOT NULL,
    "adName" TEXT NOT NULL,
    "objective" TEXT,
    "status" TEXT,
    "creativeTitle" TEXT,
    "creativeBody" TEXT,
    "creativeLinkUrl" TEXT,
    "thumbnailUrl" TEXT,
    "month" TIMESTAMP(3) NOT NULL,
    "spendCents" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "sales" INTEGER NOT NULL,
    "signUps" INTEGER NOT NULL,
    "calls" INTEGER NOT NULL,
    "messages" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PastAd_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Fact_businessId_key_idx" ON "Fact"("businessId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_businessId_url_key" ON "Asset"("businessId", "url");

-- CreateIndex
CREATE INDEX "MetaRead_businessId_createdAt_idx" ON "MetaRead"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "PastAd_businessId_idx" ON "PastAd"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "PastAd_businessId_adId_month_key" ON "PastAd"("businessId", "adId", "month");

-- AddForeignKey
ALTER TABLE "Fact" ADD CONSTRAINT "Fact_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaRead" ADD CONSTRAINT "MetaRead_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PastAd" ADD CONSTRAINT "PastAd_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

