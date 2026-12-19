-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "category" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "identifiedAt" TIMESTAMP(3),
ADD COLUMN     "logoUrl" TEXT,
ADD COLUMN     "socials" JSONB,
ADD COLUMN     "website" TEXT;

-- AlterTable
ALTER TABLE "SupportRequest" ADD COLUMN     "name" TEXT;

-- CreateTable
CREATE TABLE "BusinessIdentify" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "city" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "status" "LookupStatus" NOT NULL DEFAULT 'queued',
    "candidates" JSONB,
    "chosenId" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "usage" JSONB,
    "costMicros" INTEGER,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessIdentify_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessIdentify_userId_createdAt_idx" ON "BusinessIdentify"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "BusinessIdentify" ADD CONSTRAINT "BusinessIdentify_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

