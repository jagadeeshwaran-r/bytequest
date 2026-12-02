/**
 * Apply deterministic formatting to tracked, first-party sources.
 * Run on a dedicated refactor branch only. Does not commit, push, migrate
 * database schemas, rewrite generated artifacts, or alter production settings.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, lstatSync } from "node:fs";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const mode = process.argv[2];
if (!["--write", "--check"].includes(mode)) {
  throw new Error("Choose --write or --check");
}
const toolRoot = process.env.FORMAT_TOOL_ROOT;
if (!toolRoot) throw new Error("Set FORMAT_TOOL_ROOT to the pinned formatter installation");
const prettier = await import(pathToFileURL(resolve(toolRoot, "node_modules/prettier/index.mjs")));
// Resolve the Java plugin through its package exports; avoid depending on
// its internal distribution filename.
const { createRequire } = await import("node:module");
const requireTool = createRequire(resolve(toolRoot, "package.json"));
const pluginPath = pathToFileURL(requireTool.resolve("prettier-plugin-java")).href;

function git(args) {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr || "Git command failed");
  return result.stdout;
}

const config = JSON.parse(readFileSync(".prettierrc.json", "utf8"));
const webTypes = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".css", ".html",
  ".json", ".yaml", ".yml", ".md", ".java"]);
const report = { tracked: 0, formatted: [], alreadyFormatted: [], preserved: {}, errors: [] };

function preserve(path, reason) {
  (report.preserved[reason] ??= []).push(path);
}

/**
 * Classify all tracked paths. Applied SQL is deliberately immutable, and
 * workflow definitions stay out of automated write-back (separate review).
 */
function exclusion(path) {
  if (/(^|\/)(node_modules|build|coverage|vendor|third_party|third-party|assets)(\/|$)/.test(path) ||
      /(?:\.min\.(?:js|css)|\.bundle\.js|\.map)$/.test(path) ||
      /(^|\/)(package-lock\.json|deno\.lock|pnpm-lock\.yaml|yarn\.lock)$/.test(path)) {
    return "generated/vendor/assets/lockfiles";
  }
  if (path.startsWith(".github/workflows/")) return "workflow definitions (review separately)";
  if (extname(path) === ".sql") return "SQL migrations and fixtures (manual SQL review)";
  if (!webTypes.has(extname(path))) return "other formats";
  return null;
}

const tracked = git(["ls-files", "-z"]).split("\0").filter(Boolean);
report.tracked = tracked.length;
for (const path of tracked) {
  const reason = exclusion(path);
  if (reason) { preserve(path, reason); continue; }
  if (!lstatSync(path).isFile()) { preserve(path, "nonregular files"); continue; }
  try {
    const original = readFileSync(path, "utf8");
    const options = { ...config, filepath: path };
    if (path.endsWith(".java")) {
      options.plugins = [pluginPath];
      options.tabWidth = 4;
    }
    const formatted = await prettier.format(original, options);
    // Idempotence protects against unstable formatting plugins.
    if ((await prettier.format(formatted, options)) !== formatted) {
      throw new Error("Formatting is not idempotent");
    }
    if (formatted === original) report.alreadyFormatted.push(path);
    else {
      report.formatted.push(path);
      if (mode === "--write") writeFileSync(path, formatted);
    }
  } catch (error) {
    report.errors.push({ path, message: String(error.message || error).slice(0, 600) });
  }
}

const output = process.env.FORMAT_REPORT_DIR || "build/style-audit";
mkdirSync(output, { recursive: true });
writeFileSync(resolve(output, mode === "--write" ? "write-report.json" : "check-report.json"),
  JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({
  tracked: report.tracked, changed: report.formatted.length,
  alreadyFormatted: report.alreadyFormatted.length,
  preserved: Object.fromEntries(Object.entries(report.preserved).map(([k,v]) => [k,v.length])),
  errors: report.errors,
}, null, 2));
if (report.errors.length || (mode === "--check" && report.formatted.length)) process.exitCode = 1;
