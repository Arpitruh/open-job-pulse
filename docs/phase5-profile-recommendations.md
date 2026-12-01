# Phase 5 — Profile-driven recommendation intelligence

- Discover's `sort=fit` ("Recommended for you") ranks up to 400 newest
  filtered visible listings before pagination, with the count and explicit cap.
  Only jobs above the minimum evidence threshold and not excluded by configured
  constraints appear. Ordinary search stays available for all listings.
- A shared deterministic scoring engine uses target title alternatives (safe
  literal wildcard segments), boundary-aware skills, work mode, stated location
  and disclosed annual salary. Skills not mentioned in a description are not
  asserted to be missing job requirements. Missing pay, different currencies and
  remote eligibility are not guessed. Scores are estimates, not hiring probabilities.
- Existing stored vectors for the authenticated user's exact profile revision add
  semantic evidence when compatible dimensions are available. No API/credit usage
  or model loading on the web request. The worker uses the same scoring engine.
- Manual save calculates the current profile-only estimate immediately and never
  resets an existing application. Browsing/ranking does not create matches.
  Tracker shows last saved estimates; Discover recalculates against current profile.
- Profile preferences include optional locations and USD/INR/EUR/GBP annual salary.
  Existing USD values retain USD meaning. No conversion is inferred when currency
  changes. Remote preference excludes on-site jobs; locations are soft preferences.
- Resume extraction uses literal skill boundaries and rejects unreadable text
  rather than overwriting the profile. Profile-save UI distinguishes background
  rematching from immediate recommendations.

## Rollout

Apply the additive `20261201112000_profile_fit` migration before deploying this code.
The existing QA branch has no Prisma ledger, so the opt-in guarded
`OJP_QA_FIT_SMOKE=1` preview applies exactly that checked-in SQL once using its
direct QA endpoint; verify both columns and disable the flag after the smoke.
Production needs the baseline/migration-history reconciliation described in
Phase 1 and a coordinated Prisma migrate deploy before promotion.

The QA integration test uses real current listings, a temporary profile, and a
private listing inside a rolled-back transaction; verifies profile-only ranking
without Redis and a clearly labeled identical-vector SQL fixture. It is not a
claim of end-to-end automated matching or real generated profile vectors.
The production Redis configuration, jobs, authentication, payment and dispatch
are not changed.
