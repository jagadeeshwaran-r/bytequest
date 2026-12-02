/**
 * Inventory all tracked files and optionally produce a formatter patch.
 * Run in a clean checkout with Prettier 3.6.2 installed separately.
 * This command never pushes, commits, or modifies production.
 * @module format-audit
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { extname } from "node:path";

const write = process.argv.includes("--write");
const out = process.env.FORMAT_REPORT_DIR || "build/style-audit";
const prettier = process.env.PRETTIER_BIN || "prettier";
const extensions = new Set([
  ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx",
  ".css", ".html", ".json", ".yaml", ".yml", ".md",
]);

/** Fail fast on tool failures rather than report an incomplete inventory. */
function command(bin, args) {
  const result = spawnSync(bin, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(bin + " failed (" + result.status + "): " + result.stderr + result.stdout);
  }
  return result.stdout;
}

/** Match the explicit vendor, asset, generated and lock-file exclusions. */
function excluded(path) {
  return /(^|\/)(node_modules|build|coverage|vendor|third_party|third-party|assets)(\/|$)/.test(path)
    || /(?:\.min\.(?:js|css)|\.bundle\.js|\.map)$/.test(path)
    || /(^|\/)(package-lock\.json|deno\.lock|pnpm-lock\.yaml|yarn\.lock)$/.test(path);
}

const tracked = command("git", ["ls-files", "-z"]).split("\0").filter(Boolean);
const inventory = { formatter: [], java: [], sql: [], excluded: [], other: [] };

for (const path of tracked) {
  if (excluded(path)) inventory.excluded.push(path);
  else if (extname(path) === ".java") inventory.java.push(path);
  else if (extname(path) === ".sql") inventory.sql.push(path);
  else if (extensions.has(extname(path)) && existsSync(path)) inventory.formatter.push(path);
  else inventory.other.push(path);
}

mkdirSync(out, { recursive: true });
writeFileSync(out + "/inventory.json", JSON.stringify(inventory, null, 2) + "\n");

const counts = Object.fromEntries(Object.entries(inventory).map(([key, files]) => [key, files.length]));
console.log("Tracked file inventory:", counts);
console.log("Prettier:", command(prettier, ["--version"]).trim());

// Batch arguments to stay below platform argument-length limits.
const changed = [];
for (let index = 0; index < inventory.formatter.length; index += 100) {
  const files = inventory.formatter.slice(index, index + 100);
  const result = spawnSync(prettier, [
    "--config", ".prettierrc.json", "--ignore-path", ".prettierignore",
    write ? "--write" : "--list-different", "--", ...files,
  ], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  // Prettier check exit 1 means formatting differs; exit 2 means tool error.
  if (result.status !== 0 && (write || result.status !== 1)) {
    throw new Error("Formatter failed: " + result.stderr + result.stdout);
  }
  if (!write) changed.push(...result.stdout.split("\n").filter(Boolean));
}

const summary = {
  tracked: tracked.length, counts, mode: write ? "write" : "audit",
  unformatted: write ? null : changed.length,
  note: "Java and SQL require language-specific review; excluded and other files are inventoried only.",
};
writeFileSync(out + (write ? "/patch-summary.json" : "/summary.json"), JSON.stringify(summary, null, 2) + "\n");
if (!write) writeFileSync(out + "/unformatted.txt", changed.join("\n") + "\n");
else writeFileSync(out + "/format.patch", command("git", ["diff", "--binary", "--", ...inventory.formatter]));
console.log(JSON.stringify(summary, null, 2));
