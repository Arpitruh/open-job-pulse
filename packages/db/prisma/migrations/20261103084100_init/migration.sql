-- Baseline schema for OpenJobPulse.
--
-- This migration was missing from the repository (the folder only held an
-- empty add_hnsw_indexes.sql), so `prisma migrate deploy` could not build a
-- fresh database. It is generated from schema.prisma as of the first release.
--
-- Existing databases that were created with `prisma db push` already have
-- these tables. Mark the baseline as applied instead of running it:
--   npx prisma migrate resolve --applied 20261103084100_init
-- then run `npx prisma migrate deploy` for the later migrations.

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "WorkMode" AS ENUM ('REMOTE', 'HYBRID', 'ON_SITE');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('DISCOVERED', 'APPLIED', 'INTERVIEWING', 'OFFER_RECEIVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "EmbeddingEngine" AS ENUM ('LOCAL_MINILM', 'OPENAI_SMALL');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'INCOMPLETE');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('WEEKLY', 'MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "CreditTransactionType" AS ENUM ('TRIAL_GRANT', 'PLAN_GRANT', 'TOPUP_PURCHASE', 'FEATURE_DEDUCT', 'ADMIN_GRANT', 'REFUND');

-- CreateEnum
CREATE TYPE "OptimizationStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ScraperAdapterType" AS ENUM ('GREENHOUSE', 'LEVER', 'WORKDAY', 'RSS_ATOM', 'CUSTOM_PLUGIN');

-- CreateTable
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_members" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "phoneNumber" TEXT,
    "phoneVerified" BOOLEAN NOT NULL DEFAULT false,
    "linkedinId" TEXT,
    "linkedinProfileUrl" TEXT,
    "linkedinName" TEXT,
    "identityLockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "headline" TEXT,
    "rawResumeText" TEXT,
    "parsedSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "targetTitles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excludedTerms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minimumSalary" INTEGER,
    "preferredMode" "WorkMode" NOT NULL DEFAULT 'REMOTE',
    "embeddingEngine" "EmbeddingEngine" NOT NULL DEFAULT 'LOCAL_MINILM',
    "profileVector384" vector(384),
    "profileVector1536" vector(1536),
    "aiApiKey" TEXT,
    "aiProvider" TEXT,
    "creditBalance" INTEGER NOT NULL DEFAULT 50,
    "creditsLifetime" INTEGER NOT NULL DEFAULT 50,
    "telegramChatId" TEXT,
    "emailDigest" TEXT NOT NULL DEFAULT 'daily',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blocked_identities" (
    "id" TEXT NOT NULL,
    "emailHash" TEXT,
    "phoneHash" TEXT,
    "linkedinId" TEXT,
    "reason" TEXT NOT NULL,
    "blockedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blocked_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_attempts" (
    "id" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stripePriceId" TEXT NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'usd',
    "creditsPerCycle" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT,
    "stripeCustomerId" TEXT NOT NULL,
    "stripeSubscriptionId" TEXT,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "trialEnd" TIMESTAMP(3),
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "paymentFailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_packs" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stripePriceId" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'usd',
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "credit_packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_transactions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "CreditTransactionType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scraper_configs" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "adapterType" "ScraperAdapterType" NOT NULL,
    "label" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "cronSchedule" TEXT NOT NULL DEFAULT '0 */4 * * *',
    "requestsPerMin" INTEGER NOT NULL DEFAULT 10,
    "delayMs" INTEGER NOT NULL DEFAULT 1000,
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMP(3),
    "lastRunStatus" TEXT,
    "lastRunError" TEXT,
    "jobsIngested" INTEGER NOT NULL DEFAULT 0,
    "consecutiveFails" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scraper_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_listings" (
    "id" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "locationRaw" TEXT NOT NULL,
    "workMode" "WorkMode" NOT NULL DEFAULT 'REMOTE',
    "baseSalaryMin" INTEGER,
    "baseSalaryMax" INTEGER,
    "currency" TEXT DEFAULT 'USD',
    "applyUrl" TEXT NOT NULL,
    "sourcePortal" TEXT NOT NULL,
    "descriptionRaw" TEXT NOT NULL,
    "listingVector384" vector(384),
    "listingVector1536" vector(1536),
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "flagReason" TEXT,
    "flaggedAt" TIMESTAMP(3),
    "flaggedBy" TEXT,
    "postedAt" TIMESTAMP(3),
    "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_matches" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobListingId" TEXT NOT NULL,
    "similarityScore" DOUBLE PRECISION NOT NULL,
    "scoreBreakdown" JSONB,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'DISCOVERED',
    "appliedAt" TIMESTAMP(3),
    "resumeVersionId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_entries" (
    "id" TEXT NOT NULL,
    "jobMatchId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "payloadSnapshot" JSONB NOT NULL,
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cover_letters" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobMatchId" TEXT NOT NULL,
    "tone" TEXT NOT NULL,
    "length" TEXT NOT NULL,
    "openingStyle" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "versions" JSONB NOT NULL DEFAULT '[]',
    "promptVersion" TEXT NOT NULL DEFAULT 'cover-letter-v1',
    "aiModel" TEXT NOT NULL,
    "tokensUsed" INTEGER,
    "creditsCharged" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cover_letters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resume_optimization_runs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobMatchId" TEXT NOT NULL,
    "status" "OptimizationStatus" NOT NULL DEFAULT 'QUEUED',
    "overallScore" INTEGER,
    "atsScore" INTEGER,
    "report" JSONB,
    "promptVersion" TEXT DEFAULT 'resume-optimizer-v1',
    "aiModel" TEXT,
    "tokensUsed" INTEGER,
    "creditsCharged" INTEGER NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "resume_optimization_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills_gap_reports" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "OptimizationStatus" NOT NULL DEFAULT 'QUEUED',
    "listingsAnalyzed" INTEGER,
    "report" JSONB,
    "promptVersion" TEXT DEFAULT 'skills-gap-v1',
    "aiModel" TEXT,
    "tokensUsed" INTEGER,
    "creditsCharged" INTEGER NOT NULL,
    "triggerType" TEXT NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "skills_gap_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_members_workspaceId_userId_key" ON "workspace_members"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phoneNumber_key" ON "users"("phoneNumber");

-- CreateIndex
CREATE UNIQUE INDEX "users_linkedinId_key" ON "users"("linkedinId");

-- CreateIndex
CREATE UNIQUE INDEX "user_profiles_userId_key" ON "user_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_identities_emailHash_key" ON "blocked_identities"("emailHash");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_identities_phoneHash_key" ON "blocked_identities"("phoneHash");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_identities_linkedinId_key" ON "blocked_identities"("linkedinId");

-- CreateIndex
CREATE UNIQUE INDEX "otp_attempts_phoneNumber_key" ON "otp_attempts"("phoneNumber");

-- CreateIndex
CREATE UNIQUE INDEX "plans_stripePriceId_key" ON "plans"("stripePriceId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_userId_key" ON "subscriptions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_stripeCustomerId_key" ON "subscriptions"("stripeCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_stripeSubscriptionId_key" ON "subscriptions"("stripeSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "credit_packs_stripePriceId_key" ON "credit_packs"("stripePriceId");

-- CreateIndex
CREATE INDEX "credit_transactions_userId_createdAt_idx" ON "credit_transactions"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "scraper_configs_workspaceId_enabled_idx" ON "scraper_configs"("workspaceId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "job_listings_contentHash_key" ON "job_listings"("contentHash");

-- CreateIndex
CREATE INDEX "job_listings_companyName_idx" ON "job_listings"("companyName");

-- CreateIndex
CREATE INDEX "job_listings_discoveredAt_idx" ON "job_listings"("discoveredAt");

-- CreateIndex
CREATE INDEX "job_listings_isFlagged_idx" ON "job_listings"("isFlagged");

-- CreateIndex
CREATE INDEX "job_matches_workspaceId_status_idx" ON "job_matches"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "job_matches_userId_status_idx" ON "job_matches"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "job_matches_userId_jobListingId_key" ON "job_matches"("userId", "jobListingId");

-- CreateIndex
CREATE INDEX "activity_entries_jobMatchId_idx" ON "activity_entries"("jobMatchId");

-- CreateIndex
CREATE INDEX "notification_logs_userId_channel_idx" ON "notification_logs"("userId", "channel");

-- CreateIndex
CREATE INDEX "cover_letters_userId_jobMatchId_idx" ON "cover_letters"("userId", "jobMatchId");

-- CreateIndex
CREATE INDEX "resume_optimization_runs_userId_status_idx" ON "resume_optimization_runs"("userId", "status");

-- CreateIndex
CREATE INDEX "resume_optimization_runs_jobMatchId_idx" ON "resume_optimization_runs"("jobMatchId");

-- CreateIndex
CREATE INDEX "skills_gap_reports_userId_createdAt_idx" ON "skills_gap_reports"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_adminId_idx" ON "admin_audit_logs"("adminId");

-- CreateIndex
CREATE INDEX "admin_audit_logs_targetType_targetId_idx" ON "admin_audit_logs"("targetType", "targetId");

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scraper_configs" ADD CONSTRAINT "scraper_configs_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_matches" ADD CONSTRAINT "job_matches_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_matches" ADD CONSTRAINT "job_matches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_matches" ADD CONSTRAINT "job_matches_jobListingId_fkey" FOREIGN KEY ("jobListingId") REFERENCES "job_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_entries" ADD CONSTRAINT "activity_entries_jobMatchId_fkey" FOREIGN KEY ("jobMatchId") REFERENCES "job_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cover_letters" ADD CONSTRAINT "cover_letters_jobMatchId_fkey" FOREIGN KEY ("jobMatchId") REFERENCES "job_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume_optimization_runs" ADD CONSTRAINT "resume_optimization_runs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resume_optimization_runs" ADD CONSTRAINT "resume_optimization_runs_jobMatchId_fkey" FOREIGN KEY ("jobMatchId") REFERENCES "job_matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skills_gap_reports" ADD CONSTRAINT "skills_gap_reports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- HNSW vector indexes (cosine distance) used by semantic matching.
-- Prisma cannot declare indexes on Unsupported("vector") columns, so they are
-- maintained here by hand. If `prisma migrate dev` ever proposes dropping
-- them, remove those statements from the generated migration.
CREATE INDEX IF NOT EXISTS "user_profiles_profileVector384_hnsw_idx"
    ON "user_profiles" USING hnsw ("profileVector384" vector_cosine_ops);
CREATE INDEX IF NOT EXISTS "user_profiles_profileVector1536_hnsw_idx"
    ON "user_profiles" USING hnsw ("profileVector1536" vector_cosine_ops);
CREATE INDEX IF NOT EXISTS "job_listings_listingVector384_hnsw_idx"
    ON "job_listings" USING hnsw ("listingVector384" vector_cosine_ops);
CREATE INDEX IF NOT EXISTS "job_listings_listingVector1536_hnsw_idx"
    ON "job_listings" USING hnsw ("listingVector1536" vector_cosine_ops);
