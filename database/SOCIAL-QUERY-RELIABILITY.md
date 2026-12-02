# Social query reliability

This forward-only SQL patch refines the six existing chat and presence RPCs and adds one typed JSON helper. It preserves argument names and JSON response fields. Apply only after the existing schema, active presence, social live, and workbench migrations. Do not rerun the original CREATE TABLE scripts against a live database.

## Decisions

- Keep the deployed 30-second idle lease and the separate 60-second arrival suppression; changing lease duration requires coordinated frontend and API changes.
- Preserve the current online-only follower notification policy, one-minute freshness, hidden-profile redaction and participant history after unfollowing.
- Maintain the existing chat limits table for compatibility; enforce a true sliding 60-message/10-minute limit using an indexed and bounded message query.
- Keep the sentinel page inactive, reject it in external updates, and archive the most recent stale session timestamp before pruning.
- Do not delete existing messages, replace identity sequences, or loosen role privileges.
- Scope is the chat/presence SQL discussed, not every SQL file in the repository.

## Verification

The GitHub workflow provisions disposable PostgreSQL 17, applies the historical chat/presence baseline, applies the migration twice, and executes rollback-only behavioral assertions under service_role. The fixture uses minimal dependencies; it does not validate every integration with the full production schema, concurrent requests or performance under load.

Before release, run the workflow, then apply the migration to a production-like staging copy and run existing full-schema social tests, authorization tests, concurrent-send/arrival/cursor tests and EXPLAIN (ANALYZE, BUFFERS) with representative synthetic volume. Compare read/write latency before and after. Confirm that old clients never send the reserved all-zero page UUID or invalid cursors. Review locking and index build impact before live deployment; ordinary CREATE INDEX takes locks. The migration has not been applied to production. The live staging project was inactive when inspected.

For rollback, capture pg_get_functiondef and function ACLs for the six existing functions before deployment. Restore the prior definitions in a reviewed transaction; the additional indexes and helper can remain until dependencies and workload are reviewed. Do not remove historical messages or archived presence timestamps. The PostgreSQL workflow is a release gate, not evidence of a production benchmark.
