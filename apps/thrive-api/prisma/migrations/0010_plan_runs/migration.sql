-- CreateEnum
CREATE TYPE "PlanRunStatus" AS ENUM ('queued', 'running', 'waiting_owner', 'done', 'failed');

-- CreateTable
CREATE TABLE "PlanRun" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "status" "PlanRunStatus" NOT NULL DEFAULT 'queued',
    "step" INTEGER NOT NULL DEFAULT 1,
    "trigger" TEXT NOT NULL,
    "stoppedAgents" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "result" JSONB,
    "usage" JSONB,
    "costMicros" INTEGER,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanRunMessage" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "step" INTEGER NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT[],
    "text" TEXT NOT NULL,
    "attachment" TEXT,
    "data" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanRunMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanRun_businessId_createdAt_idx" ON "PlanRun"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "PlanRunMessage_runId_at_idx" ON "PlanRunMessage"("runId", "at");

-- AddForeignKey
ALTER TABLE "PlanRun" ADD CONSTRAINT "PlanRun_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanRunMessage" ADD CONSTRAINT "PlanRunMessage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PlanRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

