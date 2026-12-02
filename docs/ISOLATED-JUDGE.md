# Dedicated server-side judging

## Status and boundary

The strict adapter is implemented but requires a separately provisioned,
patched Judge0-compatible sandbox host. It is not deployed by GitHub Pages or
Supabase Edge Functions. The strict feature flag defaults off until staging
verification passes. The old judge paths remain unchanged when it is off.

## Architecture

Authenticated API → existing per-account quota and revision check →
authenticated dedicated judge queue → constrained sandbox process →
bounded output and provider measurements → external expected-value comparison →
existing acceptance RPC.

Expected values and case labels stay in the trusted API; the generated source
contains only test arguments. Private output, compiler diagnostics, provider
tokens and credentials never appear in learner verdicts. Only ordered complete
case results are accepted. Public-only records retain their existing ranking
partition. Full strict results use a separate benchmark version.

## Provisioning and operator controls

Use an independently hosted, dedicated Judge0 CE deployment. Consult the
[official releases](https://github.com/judge0/judge0/releases) and
[API documentation](https://ce.judge0.com/docs). Do not use the public demo
or an arbitrary third-party proxy for hidden data. CE 1.13.1 fixed known
critical vulnerabilities in older versions; verify current patches and host
security before enabling traffic. Deploy the workers on a disposable,
dedicated VM/network with no access to the application database, cloud
metadata, service tokens, production hosts or other tenants. Prefer a hardened
managed isolation service if the upstream worker cannot meet your threat model.
Never expose Docker sockets or privileged execution on the application server.

Require TLS and strong authentication on every judge endpoint. The API sends
X-Auth-Token and X-Auth-User with the same configured secret; configure both
authentication and authorization consistently, or use a trusted gateway
that enforces these credentials. Restrict accepted endpoints and methods to
queue creation and authenticated job polling. Verify unauthenticated requests
are rejected. Restrict outbound worker network access independently of the
request parameters; disable both network access and client overrides in the
judge configuration. Enforce maximum CPU/wall time, memory, process count,
file size, request size, queue capacity, worker concurrency and retention
on the host. Deny execution configuration overrides, callbacks, arbitrary
additional files and external URLs at the gateway; allow only the fixed
adapter payload fields. Do not log source, hidden data, stdout or auth headers.
Use short job-data retention and secure deletion. Monitor queue latency,
rejected jobs, worker resources and infrastructure errors without learner data.

The adapter requests a five-second CPU limit, twelve-second wall limit,
256 MiB memory, 64 processes/threads and a 256 KiB file limit. Confirm these
values are enforced and supported by the installed compiler versions. The
request deadline is 45 seconds. Polling retries known jobs; a lost POST is
never replayed automatically. Provider-side queue jobs can outlive a client
deadline, so capacity limits and cleanup on the host are mandatory.

## Configuration

Set server-only secrets (not static site variables):

- BYTEQUEST_ISOLATED_JUDGE_URL — dedicated HTTPS endpoint
- BYTEQUEST_ISOLATED_JUDGE_KEY — strong generated secret, at least 24 characters
- BYTEQUEST_ISOLATED_JAVA_ID
- BYTEQUEST_ISOLATED_PYTHON_ID
- BYTEQUEST_ISOLATED_C_ID
- BYTEQUEST_ISOLATED_CPP_ID

Resolve the four numeric language IDs from the authenticated instance's
languages endpoint and confirm supported JDK/Python/GCC versions. IDs are
instance-specific. Set BYTEQUEST_ISOLATED_JUDGE_REQUIRED=true only after
staging passes. Once required, invalid configuration, timeouts and provider
failures do not fall back to public or legacy judges for submission-create
or hidden-submit, even if the legacy external-hidden option is enabled.
Keep the external-hidden opt-in disabled. Existing public practice Run uses
its existing browser/native path and does not gain strict verification.

## Release gates

1. Pass the normal repository test suite, including actual Java/Python/C/C++
   compilation of trusted synthetic harnesses and mock transport/acceptance tests.
2. Provision the isolated staging host and independently verify auth, network
   denial, host separation, resource enforcement, queue overload behavior,
   worker cleanup and retention. Use an operator-controlled environment and
   synthetic workloads only.
3. Configure the judge-staging GitHub environment secrets and variables and
   manually run Dedicated judge staging smoke. It tests four-language
   accepted/wrong-answer outcomes, compile/runtime failure, timeout and recovery.
4. Enable strict mode in a non-production API deployment; exercise signed-in
   public/full submissions, hidden case counts, persistence, repeat nonces,
   outage behavior, revision races and profile synchronization using test accounts.
5. Run load tests and confirm current catalog contracts are supported. Deploy
   the Edge Function and activate the production flag only after sign-off;
   monitor latency and failures. Disable the strict flag to restore the old
   routing only as an explicit operational decision, not an automatic fallback.

## Limitations

The service isolates submissions, not individual cases within a suite.
Learner code and the output-only harness still share a process; test arguments
may be inspectable inside the sandbox and a malicious program may synthesize
result records. Expected outputs are never provided to the program and the
trusted API compares all results, but this is not a proof of honest execution,
a certified adversarial contest platform, or protection against every sandbox
escape. Per-case independent execution and a separately verified worker
boundary are additional contest-hardening work.

The first strict adapter supports the existing common scalar/array contracts,
Java linked lists, cycle identity, matrix returns and tree inputs. It fails
closed on unsupported contracts. Java full-suite selection in the UI remains
explicit, and practice credit remains distinct from verified acceptance.
Provider timing is whole-process measurement, not algorithm-only runtime.
The new benchmark partition must not be compared directly to legacy values.

No real judge host is provisioned, activated, or security-certified by this PR.
