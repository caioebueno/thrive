-- CreateEnum
CREATE TYPE "Confidence" AS ENUM ('low', 'medium', 'high');

-- AlterEnum
BEGIN;
CREATE TYPE "LookupStatus_new" AS ENUM ('queued', 'running', 'done', 'empty', 'failed');
ALTER TABLE "Lookup" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Lookup" ALTER COLUMN "status" TYPE "LookupStatus_new" USING ("status"::text::"LookupStatus_new");
ALTER TYPE "LookupStatus" RENAME TO "LookupStatus_old";
ALTER TYPE "LookupStatus_new" RENAME TO "LookupStatus";
DROP TYPE "LookupStatus_old";
ALTER TABLE "Lookup" ALTER COLUMN "status" SET DEFAULT 'queued';
COMMIT;

-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "presence" TEXT;

-- AlterTable
ALTER TABLE "Place" ADD COLUMN     "checked" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "confidence" "Confidence" NOT NULL DEFAULT 'medium',
ADD COLUMN     "lookupId" TEXT,
ADD COLUMN     "name" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "phone" TEXT;

-- AlterTable
ALTER TABLE "Lookup" ADD COLUMN     "checks" JSONB,
ADD COLUMN     "costMicros" INTEGER,
ADD COLUMN     "hint" TEXT,
ADD COLUMN     "usage" JSONB;

-- AlterTable
ALTER TABLE "SupportRequest" ADD COLUMN     "reason" TEXT;

-- CreateIndex
CREATE INDEX "Place_lookupId_idx" ON "Place"("lookupId");

