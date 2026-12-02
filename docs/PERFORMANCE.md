# ProSolver performance work budget

This optimization preserves the existing JavaScript, Firebase, Supabase and
judge architecture. No Spring Boot, hosting upgrades, new production cache,
database migration or UI redesign is required.

## Changes

- Schedule editor highlighting/line-number painting at most once per animation
  frame. Explicit loads flush immediately; draft persistence, undo history,
  submission source and compiler state remain synchronous.
- Skip identical catalog refresh renders using an exact content signature.
  Revisions, test data, row order and any other changed field still trigger
  the full update. The network revalidation policy is unchanged.
- Do not rebuild the problem table while its route is hidden. Opening the
  library renders the latest state, including accepted solves.
- Reuse imported Google public verification keys until the existing certificate
  refresh; validate each JWT normally. Rotation and failed imports are covered.
- Index batched signed avatar results by path rather than scanning the entire
  response for each profile. No changes to signed URL lifetimes or authorization.

## Verification

Run npm ci --ignore-scripts, then node tests/performance-work-budget.mjs.
The normal regression suite also imports these checks. Deterministic synthetic
budgets exercise 30 visual events in one frame, ten unchanged catalog refreshes
and 50 same-key verification-key lookups. They do not establish actual browser
latency or production throughput.

The manually dispatched Public performance observation workflow measures
six public endpoints, five sequential requests each, and reports median
header/total latency, maximum total time, decoded response size and failures.
It uses only public read requests, not account traffic or compiler execution.
Compare runs from the same runner region/configuration and record deployment
versions separately. Five samples are not enough for a reliable p95.

## Remaining release gates

- Desktop/mobile browser LCP, INP and CLS (Lighthouse and field data).
- Staging authenticated p50/p95/p99 and concurrency tests after staging is
  operational. Do not load-test shared production compilers or accounts.
- PostgreSQL query-plan checks on representative staging data.
- Cold/warm browser JVM and dedicated judge timing after judge activation.
- Real staging end-to-end browser verification.

Do not claim a measured 9/10 performance score until these are verified.
Backend optimizations require an independently deployed Edge Function;
GitHub Pages deployment alone updates only the frontend.
