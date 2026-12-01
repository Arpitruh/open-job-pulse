# Phase 3 — Worker operations

## Deployment modes
- Persistent worker: `npm run start --workspace=@ojp/worker` processes ingestion, matching, AI, notification dispatch and scheduled tasks. Dedicated background worker compute is paid on Render. Only use a separately authorized hosting plan.
- Scheduled discovery-only batch: `npm run start:batch --workspace=@ojp/worker` processes due sources, queued ingestion/matching and vector recovery, with a scoped Redis lease, short-lived heartbeat, graceful drain, hard time budget and stored summary. It does **not** run the Telegram bot, email/notification dispatch worker or AI credit-consuming jobs. Those require the persistent worker. Source schedules use UTC and catch up once after missed slots.
- Do not run both modes against the same queue prefix. Batch runs are serialized and skip an existing persistent heartbeat. A crashed job remains recoverable by BullMQ's stalled-job mechanism.

## Free scheduled runner (public GitHub repo)
Scheduled workflow is deliberately disabled unless all of the following are true:
1. The approved Phase 1–3 code has been deployed to the default branch and migrations are verified.
2. Repository Actions secrets `OJP_DATABASE_URL`, `OJP_DIRECT_URL`, `OJP_REDIS_URL` are set (never commit these).
3. Repository Actions variable `OJP_DISCOVERY_BATCH_ENABLED` is explicitly set to `true`.
4. At least one permitted job source is configured.

The standard public-repository GitHub runner is free, but cron runs are best-effort (every 30 minutes; can be delayed or disabled after inactivity). Manual run is available after the workflow exists on the default branch. A bounded batch can leave delayed/active jobs queued for the next run. Do not treat this as real-time or 24/7 processing. Monitor existing database and Redis quotas. Never set up billing or paid hosting automatically.

## Validation
The smoke workflow runs on the Phase 3 branch using disposable PostgreSQL/pgvector and Redis service containers. It applies migrations on that throwaway database, checks batch startup/shutdown, runs the actual public ATS ingestion queue, asserts real jobs were saved, verifies a second scrape does not duplicate URLs, and checks matching for a synthetic test profile. It expects real MiniLM 384-dimensional vectors; if model download is blocked, the matching fallback may work but the semantic check fails. No production credentials, fixture listings, or notifications are used.

## Monitoring
Admin > Scraper Health distinguishes live worker, active scheduled batch and idle/recent batch. It reports scheduled sources, processed jobs, terminal queue failures, source failures and backlog. Namespace-scoped heartbeat and status prevent preview from reporting production health.

## Rollout checklist
- Validate the smoke workflow and production migration history.
- Decide batch mode vs dedicated background worker; do not activate both.
- Configure a small number of permitted public ATS/RSS sources (no restricted job portal scraping).
- Verify first job count and deduplication; verify user-specific matching; check backlog, source failure and embedding status.
- Confirm app login and private import isolation before production promotion.

## Explicit one-time QA preview smoke
If GitHub Actions has not started, the named Phase 3 preview may opt into a bounded public-source integration check during its build. Only branch-scoped `OJP_QA_DISCOVERY_SMOKE=1`, `OJP_QA_DB_HOST`, the exact preview branch, and the isolated QA queue prefix enable it. It stores real listings in the QA DB and checks repeat ingestion, pending matching jobs and a single listing vector. It does not create users or send notifications. Normal builds remain side-effect free; the flag is disabled again after the check. A failed smoke is logged distinctly from a successful UI build.
