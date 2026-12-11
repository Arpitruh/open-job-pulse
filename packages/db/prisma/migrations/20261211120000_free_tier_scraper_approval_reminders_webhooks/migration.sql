-- CreateEnum
CREATE TYPE "ScraperApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "user_profiles" ADD COLUMN     "webhookSecret" TEXT,
ADD COLUMN     "webhookUrl" TEXT;

-- AlterTable
ALTER TABLE "scraper_configs" ADD COLUMN     "approvalStatus" "ScraperApprovalStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "requestedById" TEXT,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT;

-- AlterTable
ALTER TABLE "job_matches" ADD COLUMN     "followUpAt" TIMESTAMP(3),
ADD COLUMN     "followUpNote" TEXT,
ADD COLUMN     "followUpSentAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "scraper_configs_approvalStatus_idx" ON "scraper_configs"("approvalStatus");

-- CreateIndex
CREATE INDEX "job_matches_userId_createdAt_idx" ON "job_matches"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "job_matches_followUpAt_idx" ON "job_matches"("followUpAt");

