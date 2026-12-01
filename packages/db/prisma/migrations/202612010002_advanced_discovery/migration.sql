-- AlterEnum
ALTER TYPE "ScraperAdapterType" ADD VALUE 'ASHBY';

-- AlterTable
ALTER TABLE "job_listings" ADD COLUMN     "companyKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "deadlineAt" TIMESTAMP(3),
ADD COLUMN     "employmentType" TEXT NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "experienceLevel" TEXT NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "ownerUserId" TEXT;

-- CreateTable
CREATE TABLE "saved_searches" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_searches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_watches" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "companyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_watches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "saved_searches_userId_name_key" ON "saved_searches"("userId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "company_watches_userId_companyKey_key" ON "company_watches"("userId", "companyKey");

-- CreateIndex
CREATE INDEX "job_listings_ownerUserId_lastSeenAt_idx" ON "job_listings"("ownerUserId", "lastSeenAt");

-- CreateIndex
CREATE INDEX "job_listings_companyKey_idx" ON "job_listings"("companyKey");

-- CreateIndex
CREATE INDEX "job_listings_employmentType_lastSeenAt_idx" ON "job_listings"("employmentType", "lastSeenAt");

-- CreateIndex
CREATE INDEX "job_listings_lastSeenAt_idx" ON "job_listings"("lastSeenAt");

-- AddForeignKey
ALTER TABLE "job_listings" ADD CONSTRAINT "job_listings_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_searches" ADD CONSTRAINT "saved_searches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_watches" ADD CONSTRAINT "company_watches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing jobs were observed when discovered, not on the date of migration.
UPDATE "job_listings" SET "lastSeenAt" = "discoveredAt", "companyKey" = lower(trim(regexp_replace("companyName", '[[:space:]]+', ' ', 'g')));
