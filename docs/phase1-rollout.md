# Phase 1 — discovery rollout

This release adds the Workday adapter and authentication fixes from
`fix/cleanup-and-scraper-upgrade`, source validation and bounded HTTPS requests,
manual and automatic source triggers, MiniLM 384-dimensional local embeddings,
profile-change rematching, and recovery for missing embeddings.

## Database rollout

The deployed database predates Prisma migration history. Its tables must not be
recreated. A baseline migration has been generated from the pre-upgrade schema.

1. Verify the schema against a QA clone using Prisma migrate diff (the vector
   indexes are intentionally raw SQL).
2. For an existing database with that baseline schema and no Prisma migration
   history, resolve the baseline as applied **once**, using a direct database URL:
   `npx prisma migrate resolve --schema packages/db/prisma/schema.prisma --applied 20261103084100_init`.
3. Run `npm run db:migrate:prod`. The later migrations create the apply URL
   index and four partial HNSW indexes. For a fresh database, use migrate deploy
   directly without resolving the baseline first.
4. Verify indexes and connectivity before moving production traffic.

The additive index statements were tested on Neon branch
`phase1-discovery-qa`; all four HNSW indexes were present afterward.

## Worker

The frontend on Vercel does not execute the long-running BullMQ worker.
Use an always-on container with the existing DATABASE_URL and REDIS_URL.
Build from the monorepo root using `apps/worker/Dockerfile`, or run
`docker compose -f docker-compose.prod.yml up -d --build` with an uncommitted
.env file and an appropriate host. If using Render, use a background worker
service and confirm its plan before provisioning it. Do not use a public
frontend service as a persistent worker.

The model weights are downloaded once from the model provider and cached. Allow
outbound HTTPS and sufficient memory for the FastEmbed ONNX model. Model
initialization failures are logged and keyword matching remains available;
the recovery sweep retries missing vectors. No resume data is sent to an
external embedding API by this local path. A separate worker deployment and
model inference smoke test are required before claiming semantic matching is live.

## Acceptance checks

- Web and worker compile; source policy tests pass.
- Admin > Scrapers reports current worker heartbeat.
- Profile includes target job titles or relevant skills. Update it or upload a
  resume and confirm matches are recomputed without changing application status.
- Settings > Job Sources: add a suggested source or an official supported HTTPS
  board and select Run now. The queued status is not proof of execution.
- Verify scrape completed, new listings, non-null vectors and real matches.
- Test a bad source URL; private network targets must be rejected.
- Keep credentials in provider environment settings, not Git.
