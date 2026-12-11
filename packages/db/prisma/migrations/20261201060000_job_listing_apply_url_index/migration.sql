-- Speeds up scraper de-duplication, which looks listings up by applyUrl.
CREATE INDEX IF NOT EXISTS "job_listings_applyUrl_idx" ON "job_listings"("applyUrl");
