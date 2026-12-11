-- AlterTable
ALTER TABLE "job_listings" ADD COLUMN     "companyKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "employmentType" TEXT NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "experienceLevel" TEXT NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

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
CREATE INDEX "job_listings_companyKey_idx" ON "job_listings"("companyKey");

-- CreateIndex
CREATE INDEX "job_listings_lastSeenAt_idx" ON "job_listings"("lastSeenAt");

-- AddForeignKey
ALTER TABLE "saved_searches" ADD CONSTRAINT "saved_searches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_watches" ADD CONSTRAINT "company_watches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill existing listings so Discover filters work before the next scrape.
-- The regular expressions mirror inferExperienceLevel / inferEmploymentType in
-- packages/ai/src/job-metadata.ts (title only; scrapers add structured hints).
UPDATE "job_listings" SET
  "companyKey" = lower(regexp_replace(btrim("companyName"), '\s+', ' ', 'g')),
  "lastSeenAt" = "discoveredAt",
  "experienceLevel" = CASE
    WHEN "jobTitle" ~* '\y(lead|principal|staff|head|director|architect|manager|vp|vice president)\y' THEN 'LEAD'
    WHEN "jobTitle" ~* '\y(senior|sr|iii|iv)\y' THEN 'SENIOR'
    WHEN "jobTitle" ~* '\y(junior|jr|entry[- ]level|graduate|fresher|intern|trainee|associate)\y' OR "jobTitle" ~* '\yi\s*$' THEN 'ENTRY'
    WHEN "jobTitle" ~* '\y(mid[- ]level|intermediate|ii)\y' THEN 'MID'
    ELSE 'UNKNOWN' END,
  "employmentType" = CASE
    WHEN regexp_replace(lower("jobTitle"), '[_-]+', ' ', 'g') ~ '\y(freelance|freelancer|self employed|project based)\y' THEN 'FREELANCE'
    WHEN regexp_replace(lower("jobTitle"), '[_-]+', ' ', 'g') ~ '\y(contract|contractor|fixed term|consulting contract)\y' THEN 'CONTRACT'
    WHEN regexp_replace(lower("jobTitle"), '[_-]+', ' ', 'g') ~ '\ypart\s*time\y' THEN 'PART_TIME'
    WHEN regexp_replace(lower("jobTitle"), '[_-]+', ' ', 'g') ~ '\y(intern|internship|apprentice|apprenticeship)\y' THEN 'INTERNSHIP'
    WHEN regexp_replace(lower("jobTitle"), '[_-]+', ' ', 'g') ~ '\y(temporary|seasonal)\y' THEN 'TEMPORARY'
    WHEN regexp_replace(lower("jobTitle"), '[_-]+', ' ', 'g') ~ '\y(full\s*time|permanent)\y' THEN 'FULL_TIME'
    ELSE 'UNKNOWN' END;
