# ProSolver product readiness

## Product direction

A distraction-free coding practice platform for learners developing problem-solving skills, initially focused on Java. Prioritize trustworthy feedback, dependable progress and well-explained problems. Avoid adding unrelated features until the core learning journey is reliable.

## Baseline audit (2026-12-02 IST)

Production aggregate counts: 62 published problems, 7 registered Firebase profile records, 110 recorded server submissions, 2 distinct server submitters in the previous seven days. These counts do not establish retention, unique real-world users, or product-market fit; browser-only practice is not counted in server submissions.

Both latest merged PR workflows passed at the time of inspection. The production Supabase security advisor reported no findings; RLS was enabled on 27 inspected application tables. The performance advisor reported two missing foreign-key indexes on live events (actor and message_id) and an unused chat index. Investigate the latter with real query plans before removal. These are point-in-time findings, not a comprehensive penetration test or uptime guarantee.

## Prioritized backlog and acceptance gates

| Priority | Workstream | Definition of done |
| --- | --- | --- |
| P0 | Execution reliability | Java, Python, C and C++ supported paths return correct accepted, wrong-answer, compile-error, runtime-error and timeout outcomes; unavailable providers never create acceptance. Retry and correction revisions are covered by tests. |
| P0 | Save and sync integrity | Two dedicated accounts verify draft isolation, refresh/reopen, cross-device merges, offline recovery and duplicate submits. Accepted credit is granted only after durable recording for the relevant practice/verified flow. |
| P0 | Security | Review RLS, RPC grants, auth boundaries, Firebase configuration, rate limits, creator abuse prevention and private-suite isolation. Verify negative access tests and secret-handling procedures. |
| P0 | Publishing quality | Add independently trusted reference validation before a problem earns a verified publication label. Until then, author-side validation is not independent server verification; review published problems manually. |
| P0 | Ranking integrity | Clearly distinguish synced practice rankings from independently verified competition results. Keep existing learner history; do not silently turn practice records into contest acceptance. A trusted judge is required for adversarial competition. |
| P1 | Database performance | Evaluate covering indexes on live-event actor and message_id, measure query plans on a safe environment, and review before deployment. |
| P1 | Content | Grow from 62 to 150, then 300, only after original/licensed statements, constraints, reference correctness, public examples, edge cases, complexity and hidden suites are reviewed. Test references and deliberately incorrect solutions; avoid duplicates. |
| P1 | User adoption | Recruit 5–10 consenting testers, observe first solve and repeat sessions, and collect structured feedback without publishing personal data. |
| P1 | Release monitoring | Run public smoke checks after deployment; establish authenticated E2E in a separate test environment. Investigate and record failures before release. |
| P2 | Onboarding | Explain first problem, Run versus Submit, practice versus verified scope and privacy controls in concise language. |
| P2 | Differentiation | Improve learning-oriented solve lists, spaced practice and explanations only after the core path is stable. |

## Metrics to establish

Track aggregate activation (first completed solve), returning learners, weekly active learners, unique verified submitters, verdict errors by provider, sync failures, and p50/p95 execution time. Define each event and denominator first. Separate infrastructure errors from ordinary learner compile errors. Do not treat the current server-submission count as a complete measure of practice activity. Collect only the minimum needed data and disclose any new analytics collection before enabling it.

## Release and rollback

1. Open focused pull requests with regression tests; avoid bundling unrelated database, UI and judge changes.
2. Require passing CI, inspect diff and verify changed flows with synthetic test accounts.
3. Deploy frontend and backend changes as separate reviewed releases when possible. GitHub Pages does not deploy Supabase Edge Functions.
4. Run `node scripts/production-smoke.mjs` and record the result. Public smoke tests are not authenticated E2E.
5. Keep the last known good frontend commit and backend release reference; revert the relevant change if acceptance, auth or sync regresses.
6. Apply reviewed schema migrations only with backups and a rollback plan. Never drop a production index solely because an advisor currently marks it unused.

## Current limitations

A production-grade isolated private judge, independent publication validation, verified contest ranking, authenticated browser E2E, retention measurement and expansion to 150+ reviewed problems remain release work. No claim of product-market fit, universal compiler availability, or full security is made.
