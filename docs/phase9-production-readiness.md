# Phase 9 — Security and production readiness

## Changes
- Signup always provisions USER; admin privileges require a separately authorized operator action.
- JWTs carry a database session version; password reset increments it atomically. All tokens issued before this migration must sign in again.
- PostgreSQL atomic fixed-window rate limits use HMAC identifiers; independent of Redis. Account and phone limits complement IP and authenticated API limits. Public auth endpoints fail closed if protection is unavailable. Fixed windows can permit bursts at a boundary; external edge protection is still recommended.
- Cross-origin browser mutations are rejected, declared request sizes bounded; NextAuth and signed Stripe webhooks retain their own protocol verification. This is not a replacement for platform-level body size limits or DDoS controls.
- OTP verification limits and blocked/assigned-phone checks protect account identity; verified phones cannot be replaced through onboarding.
- Credit grants are transactional, serialized per profile and idempotent by Stripe checkout/payment ID. Legacy topups are checked against payment metadata; historical plan grants without checkout IDs need reconciliation before replay. Failed webhook processing returns 500 for retry. Existing trial notification and subscription event handling remain separate.
- Public /api/health/live and /api/health/ready return only status; admin /admin/system shows DB, Redis, worker heartbeat and aggregate queue/source/data health, not user data.
- Batch scheduling recovers interrupted source runs outside the pending queue and removes up to 1,000 rate buckets expired by over one day on each scheduling pass.

## QA validation
Deploy only branch phase3/worker-operations with QUEUE_PREFIX=ojp-phase3-qa. One-time OJP_QA_SECURITY_SMOKE=1 is guarded by Vercel preview, branch, queue prefix, and expected QA DB hostname. It applies the additive migration only if absent and runs rollback fixtures. Disable flag after passing. No actual SMS, email, payment, or production changes are needed.

## Production release — operator approval required
1. Review QA build, regression tests, migration SQL, and provider configuration. Verify production and QA database endpoints and queue namespaces differ. Do not copy QA credentials into production.
2. Back up / branch the production database. Inspect migration history and actual schema. Existing manually applied migrations must be reconciled/baselined only after equivalent schema is verified; do not run a baseline against populated tables blindly. Apply pending additive migrations with Prisma migrate deploy using the approved direct production connection.
3. Keep NEXTAUTH_SECRET stable; confirm recovery origin and encrypted key settings. Announce one-time re-login and verify explicitly provisioned existing admins; never use signup to bootstrap admin.
4. Deploy web and worker versions together. Confirm /api/health/live and /api/health/ready return 200, then sign in as an authorized admin and review System health. Check expired-bucket retention, stale source recovery, listing counts, matching backlog and digest backlog. Worker availability is separate from web readiness.
5. Configure an authorized Redis service and queue namespace before starting scheduled or persistent background execution. Confirm heartbeat, batch drain and queue limits. Keep paid/provider integrations disabled until separately approved. Confirm source permissions, robots rules and limits.
6. In an authorized sandbox, verify real provider configuration and Stripe signed events, repeated event delivery, recovery emails and SMS. Reconcile historical plan grants before manually replaying old Stripe events; reconcile pack prices/currency and credits with Stripe. Validate subscription event ordering separately. Do not send notifications or charge real users during QA.
7. Monitor HTTP 429/503, DB connection usage, worker failures, and webhook retry counts. Verify that normal account onboarding and password reset work; anonymous health endpoints must reveal no secrets. No automated production promotion is configured by this work.
8. If rollback needed, restore previous web/worker deployment while retaining additive columns/table/index. Do not drop security tables, ledger keys or user data. Reconcile any queued work and payment events before resuming. Rolling back authentication code re-enables old session behavior; keep risky routes restricted until fixed.

## Remaining gates
A running Redis/worker, authorized signed-in QA walkthrough, and provider sandbox end-to-end tests are needed before production activation. Monitor public API rate limit capacity, trusted Vercel forwarding headers and request-origin handling on the intended custom domain; use edge rate limiting for larger abuse volumes. Historical Stripe plan-credit reconciliation and subscription event ordering are not fully addressed by this phase.
