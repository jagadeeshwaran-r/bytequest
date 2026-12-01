# Security policy

Report suspected vulnerabilities privately to the repository owner using GitHub private vulnerability reporting when enabled. Do not post credentials, personal data, private test cases or exploit details in a public issue.

## Firebase key alert and safe rollout

Firebase web configuration is intentionally public. The key identifies a project; it does not replace authentication or authorization. See https://firebase.google.com/docs/projects/api-keys.

1. In Google Cloud Console, inspect the existing key's API restrictions, usage and enabled APIs. Review unexpected usage and Identity Toolkit quotas. Restrict the key to required Firebase APIs; never reuse it for unrelated paid Google APIs.
2. Create a separate key in the same project for server-side account deletion, restricted to Identity Toolkit API. If fixed server egress is available, also restrict by that IP. Store it as `BYTEQUEST_FIREBASE_SERVER_API_KEY` in Supabase Edge Function secrets; never commit it. Deploy the reviewed function before changing browser key application restrictions. The current public-key fallback is temporary compatibility only.
3. Test fresh Google sign-in, token refresh, progress sync and account deletion using a disposable account. Only then restrict the browser key to the actual trusted website/referrer origins (including Firebase auth handler as required); repeat the tests. If rotation is warranted, deploy the replacement first and revoke the old key only after validation.
4. Inspect the GitHub alert and close as intentionally public only after verifying the key's scope and usage, or as revoked if actually revoked. Do not dismiss real private credentials. Check the production Supabase security advisor and logs as well.

## Security boundaries

- Verify Firebase identity on every private API operation; do not trust client IDs or roles. Keep the exact issuer, audience and Google provider checks.
- Keep private data and RPCs inaccessible to browser database roles. Review RLS and grants for each schema change.
- Never include Supabase service credentials, Firebase service accounts, OAuth client secrets or judge tokens in frontend assets. Use server-side secrets. Public Firebase configuration and Supabase publishable keys are not privileged secrets.
- Java browser practice is self-reported, not a trusted competitive result. Never expose hidden tests or send them to third parties without explicit opt-in.
- Review dependency updates, monitor abuse and require passing pull request verification before production merges.
- GitHub Pages does not provide arbitrary custom response headers; a full enforced CSP and frame-ancestors policy require a hosting layer that supports response headers and compatibility testing of Google sign-in and the browser JVM.

A clean security advisor or passing test suite is not proof that no vulnerabilities exist.
