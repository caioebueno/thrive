-- CreateEnum
CREATE TYPE "JournalKind" AS ENUM ('first_plan', 'daily', 'weekly');

-- CreateEnum
CREATE TYPE "JournalStatus" AS ENUM ('draft', 'published', 'held');

-- CreateEnum
CREATE TYPE "JournalActionStatus" AS ENUM ('waiting', 'approved', 'skipped', 'expired');

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" "JournalKind" NOT NULL,
    "status" "JournalStatus" NOT NULL DEFAULT 'draft',
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "blocks" JSONB NOT NULL,
    "planRunId" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalAction" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "approveLabel" TEXT NOT NULL,
    "skipLabel" TEXT,
    "preview" JSONB,
    "change" JSONB NOT NULL,
    "status" "JournalActionStatus" NOT NULL DEFAULT 'waiting',
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "JournalAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JournalEntry_businessId_status_date_idx" ON "JournalEntry"("businessId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_businessId_date_key" ON "JournalEntry"("businessId", "date");

-- CreateIndex
CREATE INDEX "JournalAction_entryId_position_idx" ON "JournalAction"("entryId", "position");

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalAction" ADD CONSTRAINT "JournalAction_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

