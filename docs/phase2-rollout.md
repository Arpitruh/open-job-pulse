# Phase 2: Advanced discovery

## What changed
- Signed-in /discover feed with keyword, title, company, location, employment type, estimated title-based experience, workplace, source, age, salary and watchlist filters. India uses explicit geographic terms; it does not assert that every remote role is eligible.
- Annual disclosed INR compensation shown in lakh per annum (LPA); salary ordering is currency-specific. Pay, employment type and experience are left unknown when the source does not establish them.
- Ashby public posting API plus Greenhouse, Lever, Workday and opt-in RSS/Atom sources. Configure permitted public job-board/feed URLs in settings. Arbitrary careers-page crawling or scraping restricted job portals is not supported.
- Private manual link imports (user enters the title, company, mode, and optional description/deadline); saving creates or preserves a tracker record without fabricating a match score. An existing public listing may be saved instead if the URL is already known.
- User-specific saved searches and company watches. Matching, listing lookup and admin moderation exclude other users' private imports.
- Public source sightings update lastSeenAt. Listings absent for over 30 days and entries with an explicit past deadline are hidden by default. Staleness is not proof a listing closed. Source cutoffs and pagination can affect sightings.
- BullMQ QUEUE_PREFIX defaults to bull (production behavior unchanged); the QA preview uses ojp-phase2-qa to prevent submitting work to production queues. A QA worker must use the same prefix and QA database.

## Rollout
1. Start with the Phase 1 baseline and index migration. Back up the production DB and check its migration history before applying Prisma migrations.
2. Apply the additive 202612010002_advanced_discovery migration on staging, then run `npm run db:generate --workspace=@ojp/db`.
3. Run worker tests and both application type-check/build commands.
4. Set Preview DATABASE_URL and DIRECT_URL to isolated QA, not production. Set QUEUE_PREFIX for preview and QA worker; configure preview-specific auth URL, and separate Redis service and external integrations before testing notifications, billing or OAuth.
5. Configure a permitted public source, run it, inspect real ingested listings and verify deduplication, freshness, source filters, owner privacy, saved search, watchlist, and tracker behavior with test accounts.
6. After QA sign-off, apply migrations and deploy worker/web in a coordinated rollout. A persistent worker and its embedding runtime are still required; the serverless frontend alone does not ingest jobs.

No fixture listings are included and no production migration is applied by this branch.
