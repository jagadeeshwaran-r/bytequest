# ProSolver code style and documentation

## Source boundaries

| Area | Responsibility |
| --- | --- |
| `dist/` | First-party browser ES modules, HTML, CSS and public assets. This directory is also the deployed site; it is not entirely generated output. |
| `java/` | Java 17 browser compiler bridge, using the existing `quest` package. |
| `supabase/functions/bytequest-firebase/` | Authenticated API, database adapters, domain and judge modules. |
| `database/` | PostgreSQL schema and forward migrations; preserve applied migrations. |
| `scripts/` | Build, smoke-test and maintenance commands. |
| `tests/` | Behavior regressions, compiler tests and source-contract checks. |

## Naming and namespaces

Use native ES modules and named exports for JavaScript, not global namespace objects.
Prefer domain-specific modules, camelCase functions/variables, PascalCase classes,
UPPER_SNAKE_CASE for genuine constants, and descriptive filenames. Avoid abbreviations
unless established by the domain. Keep Java packages lowercase and Java class names
PascalCase. SQL uses snake_case, explicit schema qualification, and meaningful aliases.

Do not rename existing exported APIs, database RPC names, Java bridge packages,
DOM IDs, storage keys, asset URLs or database columns merely to improve style.
They are compatibility contracts. Introduce aliases or versioned migrations if
renaming becomes necessary.

## Formatting

Use two spaces for JS/TS/CSS/HTML/JSON/YAML and four for Java and SQL.
Use LF endings and final newlines. JavaScript uses double quotes, semicolons,
and a 100-column target. SQL keywords are uppercase, clauses are indented
and security-sensitive functions document privileges and transaction boundaries.
Keep generated Java harness strings, fixtures, SVG artwork, vendor files and
lockfiles intact unless there is a separate reason to change them.

## Documentation comments

- A module/class doc comment states its responsibility and trust boundary.
- Public functions document input contracts, return values, units, errors and side
  effects when relevant. Use JSDoc in JS, Javadoc in Java, and comments around SQL
  functions and non-obvious query constraints.
- Explain why a rule exists, especially retry semantics, authorization, UTC time,
  race prevention and cache invalidation. Do not merely paraphrase a statement.
- Do not claim stronger guarantees than the code actually provides.

## Repository-wide audit and migration

The Code style audit workflow inventories **all tracked paths** and checks the
supported first-party text formats with pinned Prettier 3.6.2. It uploads
`inventory.json`, `unformatted.txt`, a summary and a candidate formatting patch.
Java and SQL are inventoried separately for language-specific review; assets and
generated/vendor files are not rewritten. The workflow uses an ephemeral checkout
and read-only repository credentials; it does not push formatting changes.

To run locally, install Prettier 3.6.2 outside the repository, point
`PRETTIER_BIN` at its executable, and run:

```sh
node scripts/format-audit.mjs
# On a clean, disposable branch only:
node scripts/format-audit.mjs --write
npm ci --ignore-scripts
npm run build
npm test
```

Many existing regression tests inspect exact source strings or HTML/CSS structure.
Do not merge a blanket formatter patch until these tests are reviewed and
semantic behavior is verified. Keep semantic changes separate from style changes.
For Java, preserve the generated harness bytes and public bridge signature; for
SQL, run the isolated PostgreSQL regression suite and verify migration compatibility.
Formatting audit coverage is not equivalent to manual documentation coverage,
and a passing formatter is not evidence of functional correctness.

Roll out by domain: pure browser models, shared API/domain modules, browser UI,
styles/markup, Java bridge, then SQL and tests. Review each diff and require
existing CI to pass before merging. Add behavioral tests before replacing
format-sensitive source assertions, rather than disabling them.
