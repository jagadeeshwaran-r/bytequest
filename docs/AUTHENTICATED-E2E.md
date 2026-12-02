# Authenticated end-to-end verification

Two suites serve different purposes. Do not report either as passing until
its actual workflow succeeds.

## Automated HTTP integration

`node tests/authenticated-http-e2e.mjs` uses a real loopback HTTP server,
the existing Cloud client, production request handler and real RS256 JWT
verification. Locally generated signing keys, test accounts, in-memory
database and deterministic judge are fixtures. It exercises token rejection,
CORS, authorization, two-device revision conflicts and merging, draft
ownership, submission outage/wrong-answer behavior, receipt replay,
reference unlocking and account switching. The separate PR workflow runs
without credentials. It complements, not replaces, PostgreSQL and compiler
tests. It does not contact Google or Supabase.

## Real authenticated staging browser suite

The manual **Authenticated staging browser E2E** workflow runs actual
Chromium with the deployed UI, Firebase SDK, API, PostgreSQL and dedicated
judge. It requires genuine Google sign-in sessions, not Firebase custom
tokens: the production verifier intentionally rejects non-Google identity
providers. No production auth rules are relaxed.

### Setup (operator only)

1. Provision an active, isolated staging Supabase project and separate
   Firebase project, enable Google sign-in, and authorize the staging site
   domain. Deploy the current database schema and API to staging only.
   The current Edge Function has a hard-coded production Firebase project
   ID and allowed origins; adjust them in the staging deployment copy
   (also use the staging public Firebase config in its domain module).
   Deploy a staging copy of the existing frontend, with its config.js and
   firebase-config.js pointing exclusively at staging. Use a distinct HTTPS
   site origin. Do not change production configuration.
2. Provision and verify the dedicated judge described in ISOLATED-JUDGE.md;
   activate strict mode in the staging backend. The browser suite explicitly
   requires the isolated compiler identity, not public-provider success.
3. Create two disposable, verified, non-admin Google test accounts with
   no real learner data. Sign into staging manually in separate clean
   Playwright browser contexts. For example, use the pinned Playwright
   CLI `codegen --save-storage=auth-a.json <staging-site>` and sign in
   through the real Google popup, then close the context; repeat for B.
   Alternatively save `context.storageState({indexedDB:true})` after
   successful login. Ensure the state contains Firebase local persistence.
   Do not automate Google's password or MFA prompt, use production accounts,
   or weaken the authentication verifier.
4. Create a protected GitHub environment named `authenticated-staging`,
   with required reviewers and main-branch deployment restrictions.
   Set environment variables E2E_STAGE_SITE, E2E_STAGE_SUPABASE_URL,
   E2E_STAGE_FIREBASE_PROJECT, E2E_STAGE_FIREBASE_KEY,
   E2E_STAGE_PUBLISHABLE_KEY, E2E_UID_A and E2E_UID_B. Set environment
   secrets E2E_EMAIL_A/B and E2E_AUTH_A/B (base64-encoded storage-state
   JSON for each test account). These session files are credentials:
   keep them outside the repository, do not paste into chat, do not upload
   artifacts, and rotate/revoke fixture sessions if exposed or expired.
   Only put the browser-safe publishable database key in these settings;
   never put a service-role key in Playwright.
5. Run the manual workflow from reviewed main. It fails if staging
   configuration or either session is missing. It verifies the deployed
   frontend configuration, API health/project, both account IDs/emails and
   non-admin status; it denies production hosts and production Firebase
   keys in browser requests and strips non-auth storage from saved states.

### Test coverage

- Genuine Firebase sessions, anonymous/invalid token rejection and admin denial.
- Browser profile editing and two separate account identities.
- Studio private draft isolation, published fixture revision and hidden-suite privacy.
- Editor persistence, refresh, independent devices, mobile viewport, offline
  draft retention and reconnection.
- Java browser Run with no verified receipt, real server wrong/compile/runtime/
  timeout verdicts, all four languages through the strict judge, stale revisions,
  idempotent receipts and private-source access denial.
- Browser Submit with a full private suite, durable solve sync, submission
  history, reference authorization and profile/calendar/rhythm rendering.
- Leaderboard, mutual follows, chat replay/read state, presence privacy,
  event polling and browser logout.

The suite mutates only fixture data in staging. Each execution creates a
uniquely named published synthetic problem and corresponding submissions,
drafts and messages. It updates only the two explicitly identified
fixture profiles (existing profiles must use the e2e_ username prefix).
Use a disposable database or periodically reset its fixture data.
There is no automatic deletion of learner accounts, global announcements,
maintenance setting changes, or destructive cleanup. Do not copy staging
fixtures back into production. Actual notification delivery, OAuth popup
automation, administrator mutation workflows, sandbox escape testing,
load/performance testing and comprehensive cross-browser coverage remain
separate release gates. The stage suite is primarily Chromium; community
API probes use real auth and real persistence but are not all UI clicks.

The test harness is committed; the real staging run is **not yet verified**.
At initial audit the available staging Supabase project was inactive.
No staging account credentials, production data or deployment settings
were changed.
