# Repository readability refactor

## Scope and conventions

Keep the current JavaScript/Supabase architecture. The formatting pass targets
first-party JavaScript, TypeScript, Java, CSS, HTML, JSON, Markdown and supported
YAML files. Existing ES module exports, Java packages, DOM identifiers, database
RPC signatures, storage keys, user-facing strings and judge contracts remain
compatibility boundaries. See [CODE-STYLE.md](CODE-STYLE.md).

Use two-space indentation for web sources, four for Java, consistent spacing,
blank lines between responsibilities, descriptive identifiers, and documentation
comments that explain contracts, units, ownership, race prevention, validation and
side effects. Add meaningful comments manually; formatting alone is not a
semantic refactor.

The critical browser and Edge modules receive reviewed module/function
documentation in this branch. Do not add generic comments to every trivial
statement. Large-module decomposition, dependency cleanup and SQL formatting
need separate behavior-preserving reviews.

## Full formatting candidate

The branch-only workflow runs pinned Prettier and its Java plugin against every
tracked path, records a complete inventory, checks idempotence, and attempts
to push the candidate formatting commit to this exact refactor branch only.
It runs the existing build, compiler/security, SQL-source and authenticated
HTTP regression tests without disabling format-sensitive assertions.
The workflow does not merge or deploy.

The generated report classifies generated/vendor assets, lockfiles, SQL and
workflow definitions separately; SQL migrations that may already have been
applied are not automatically rewritten. Workflow YAML requires separate review.
No production secrets are required. No dependency changes are made to the
application lockfile.

Review the candidate diff and test results before merging. In particular,
some existing tests inspect exact source strings or HTML layout; migrate those
assertions to appropriate semantic/behavioral tests before accepting a changed
source shape. Never remove a security or behavior test simply to obtain a green
formatting PR.

A complete syntax-formatting pass does not prove all functions have been
documented, that every file is architecturally optimal, or that the full
authenticated staging suite has passed. Keep this PR in draft until those
release gates are understood and the existing regression suite passes.
