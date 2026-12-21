-- AlterEnum
ALTER TYPE "FactSource" ADD VALUE 'social';

-- AlterTable
ALTER TABLE "Fact" ADD COLUMN "socialReadId" TEXT;

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN "socialReadId" TEXT;

-- CreateTable
CREATE TABLE "SocialRead" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "status" "MetaReadStatus" NOT NULL DEFAULT 'queued',
    "trigger" TEXT NOT NULL,
    "accounts" INTEGER,
    "posts" INTEGER,
    "credits" INTEGER,
    "stoppedBy" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialRead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "socialReadId" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "name" TEXT,
    "bio" TEXT,
    "followers" INTEGER,
    "postsCount" INTEGER,
    "postsRead" INTEGER NOT NULL DEFAULT 0,
    "foundFrom" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialRead_businessId_createdAt_idx" ON "SocialRead"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialAccount_businessId_idx" ON "SocialAccount"("businessId");

-- AddForeignKey
ALTER TABLE "SocialRead" ADD CONSTRAINT "SocialRead_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialAccount" ADD CONSTRAINT "SocialAccount_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
