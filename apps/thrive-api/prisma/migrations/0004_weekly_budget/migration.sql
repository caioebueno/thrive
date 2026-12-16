-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "budgetRequestKey" TEXT,
ADD COLUMN     "budgetSavedAt" TIMESTAMP(3),
ADD COLUMN     "weeklyBudgetCents" INTEGER;

