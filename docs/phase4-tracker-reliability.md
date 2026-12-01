# Phase 4 — Discovery and tracker reliability

- Discovery has a title-only search and user-scoped tracker filters (new to me,
  tracked, or a specific application stage). Filters round-trip in saved searches.
  Result pages are clamped when a filter changes or listings disappear.
- Job cards link directly to their owner-visible tracker record. The tracker has
  multi-term title/company/location search, work-mode and archive filters, active
  application counts, refresh and explicit empty states.
- Status and notes are persisted with the activity entry in the same database write.
  A retry with unchanged state does not duplicate an activity. Concurrent edits use
  optimistic concurrency checks; the original application date is preserved.
- The tracker no longer depends on Redis for a successful update. The browser
  receives the committed database snapshot; realtime sync is best effort and bounded,
  with manual refresh, tab-focus refresh and a once-per-minute visible-tab fallback.
- Realtime pub/sub is scoped by queue prefix; the default production channel remains
  compatible. Telegram callbacks verify the actual linked private chat before editing
  tracker status. AI jobs and status updates are not failed by an SSE outage.
- This phase introduces no database migration, paid service, or production activation.

## Verification
Run worker unit tests and both application builds. The named isolated cumulative QA
preview can opt into a one-time `OJP_QA_TRACKER_SMOKE=1` build check. It uses the exact
tracker database helpers on a real public listing and two synthetic users inside a
rolled-back transaction. It checks owner isolation, new/tracked/stage predicates,
first-applied timestamps, retry idempotency, notes/activity and no persistent test
records. Guarded by preview branch, isolated queue prefix, and QA database hostname.
Disable the flag after testing. This verifies database operations, not an authenticated
browser session or a production Redis connection.

The cumulative Phase 3 preview branch is retained so Phase 4 can safely reuse its
branch-scoped QA database and auth configuration; production remains on its existing
deployment.
