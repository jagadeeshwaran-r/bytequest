# ProSolver security policy

ProSolver is an early-stage learning product, not an adversarial contest judge.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting feature if enabled on this repository. If it is unavailable, open a general issue requesting a private reporting channel; do not include exploit details, credentials, private test cases, or another learner's data in a public issue. Do not test against other learners' accounts or run destructive or high-volume requests.

Include the affected component, the minimal safe reproduction, the expected and actual behavior, and the impact. Use synthetic data. Remove tokens, account identifiers and personal information from screenshots or logs.

## Trust boundaries

- Firebase verifies learner identity; the API derives the owner from the verified token, never from request-body fields.
- The Supabase service credential belongs only in the server environment. The browser configuration contains publishable keys, not service credentials.
- Browser-only Java practice is self-reported. It is not a trusted competitive result. Server verification is scoped to the actual suite executed; public-only acceptance does not prove hidden-suite acceptance.
- Hosted compiler output validation is defense in depth, not proof of a fully isolated adversarial judge.
- Private suites, references, drafts and private messages must remain owner- or role-authorized. Do not forward hidden tests to external providers unless explicitly authorized.
- Account deletion requires recent authentication; account-level rate limits and server authorization remain necessary regardless of CORS.
- Creator validation currently includes a client-side reference-solution run. The server checks problem contracts, but publishing must not be represented as independently server-verified until a trusted publishing validation gate is implemented.

## Release security checklist

1. Review changed authorization paths and data exposure, including RLS, grants, storage and RPC execution permissions.
2. Run `npm ci --ignore-scripts`, `npm run build` and `npm test` with the documented JDK/native toolchains.
3. Run `node scripts/production-smoke.mjs` after deployment.
4. Test signed-in and signed-out flows with dedicated test accounts, including ownership denial, a failed submission, a successful submission, and cross-device sync.
5. Review Supabase security/performance advisors and deployment logs. Rotate any exposed secret and revoke obsolete credentials; never commit secrets.
6. Keep rollback instructions and known limitations in the release record.

Passing automated checks or receiving no database-advisor findings is not a security certification. Report and remediate regressions before claiming readiness.
