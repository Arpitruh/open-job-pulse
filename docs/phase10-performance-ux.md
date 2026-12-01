# Phase 10 — Performance and responsive workflow

## Delivered
- React request-local session/context deduplication across protected layouts and pages; no shared user-data cache or slower revocation.
- Board list/refresh selects compact owner-scoped summaries (no job body, note text, history, or cover letter bodies). Details are separately authenticated via GET /api/matches?match=ID and loaded on opening a card. An unauthorized/removed detail cannot remain visible after its response. List returns compact BoardMatch records; mutation contracts remain unchanged.
- Initial rendering is bounded to 20 cards per stage with "Show more", while search still covers the complete set of summaries. Deep links select jobs even beyond the first batch. All compact summaries still load at once; very large boards will benefit from server-side pagination in a subsequent phase.
- Desktop drag/drop and mobile stage selector/status-change controls. Bottom navigation on phones and compact headers. Dashboard route loading skeleton, detail loading/error/retry, and card-level keyboard opening.
- Analytics performs one owner-scoped SQL aggregate for historical/current pipeline metrics rather than ten overlapping queries. Four total page query operations including recent matches and planner counts; no inferred stage progression.
- Parallel independent discovery queries; minimize offscreen card rendering and remove repeated reminder polling reinitialization on navigation.
- Four additive indexes for user+match sorting and activity/history scans. Performance depends on actual database size and query mix; no Lighthouse or production latency claims inferred from fixture sizes.

## QA
One-time OJP_QA_PERFORMANCE_SMOKE flag is scoped to the isolated preview branch and guarded by the expected QA DB hostname and queue prefix. Verify indexes, owner isolation, full-detail access, historical aggregate parity with the prior queries, fixture payload bytes, rollback, and preserved real listing count. Disable the flag after passing.

## Production
Production has not been changed. Review the Phase 9 rollout gates before promoting. Inspect migration history and actual schema, back up, apply the security migration first, then the performance indexes. For large tables, schedule index creation in a maintenance window or use reviewed CREATE INDEX CONCURRENTLY followed by migration-history reconciliation; the bundled migration builds standard indexes and can temporarily block writes. Measure real query plans, latency, browser interaction and memory before/after. Keep external providers and background worker activation separately authorized.

## Local verification
The server-rendered UI fixture confirms only 20 cards in a populated stage (25 total across the fixture's two populated stages), mobile navigation/stage-control markup, and no eagerly rendered detail panel. Interactive viewport testing could not run because the execution environment's Chromium launcher has no browser binary. Verify mobile/desktop interaction with an authenticated QA account before production.
