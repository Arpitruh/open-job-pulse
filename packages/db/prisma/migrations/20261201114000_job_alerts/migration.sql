-- Additive migration: new alerts are opt-in and existing users remain unchanged.
-- AlterTable
ALTER TABLE "users" ADD COLUMN     "profileAlertCursorAt" TIMESTAMP(3),
ADD COLUMN     "profileAlertCursorId" TEXT,
ADD COLUMN     "profileAlertLastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "profileAlertSince" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "job_matches" ADD COLUMN     "emailDigestBatchId" TEXT;

-- AlterTable
ALTER TABLE "notification_logs" ADD COLUMN     "dedupeKey" TEXT;

-- AlterTable
ALTER TABLE "saved_searches" ADD COLUMN     "alertCursorAt" TIMESTAMP(3),
ADD COLUMN     "alertCursorId" TEXT,
ADD COLUMN     "alertLastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "alertSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "job_alerts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobListingId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "searchName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "job_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_digest_batches" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "digestType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "providerNotificationId" TEXT,

    CONSTRAINT "email_digest_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_alerts_userId_readAt_createdAt_idx" ON "job_alerts"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "job_alerts_userId_jobListingId_key" ON "job_alerts"("userId", "jobListingId");

-- CreateIndex
CREATE INDEX "email_digest_batches_userId_status_createdAt_idx" ON "email_digest_batches"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "job_matches_userId_emailDigestBatchId_createdAt_idx" ON "job_matches"("userId", "emailDigestBatchId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notification_logs_dedupeKey_key" ON "notification_logs"("dedupeKey");

-- CreateIndex
CREATE INDEX "saved_searches_alertSince_alertLastCheckedAt_idx" ON "saved_searches"("alertSince", "alertLastCheckedAt");

-- AddForeignKey
ALTER TABLE "job_matches" ADD CONSTRAINT "job_matches_emailDigestBatchId_fkey" FOREIGN KEY ("emailDigestBatchId") REFERENCES "email_digest_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_alerts" ADD CONSTRAINT "job_alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_alerts" ADD CONSTRAINT "job_alerts_jobListingId_fkey" FOREIGN KEY ("jobListingId") REFERENCES "job_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_digest_batches" ADD CONSTRAINT "email_digest_batches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

