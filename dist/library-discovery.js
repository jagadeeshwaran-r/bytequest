/**
 * Pure problem-catalog helpers. The caller owns rendering and persistence.
 * Never infer an unsolved problem while account history is still loading.
 * @module library-discovery
 */

/** Difficulty order used by the catalog's sort selector. */
const order = { Easy: 0, Medium: 1, Hard: 2 };

/**
 * Sort a copy of the catalog, preserving library number as the tie-breaker.
 * @param {Array<{id: string, title: string, difficulty: string}>} rows
 * @param {string} sort - Current sort option.
 * @param {Map<string, number>} numbers - Stable library positions by problem ID.
 * @param {string[]} recent - Most recently attempted problem IDs first.
 * @returns {Array} A sorted copy; the supplied array is never mutated.
 */
export function sortCatalog(rows, sort, numbers, recent = []) {
  const rank = new Map(recent.map((id, i) => [id, i]));

  function compare(a, b) {
    switch (sort) {
      case "title":
        return a.title.localeCompare(b.title);
      case "difficulty":
        return (order[a.difficulty] ?? 9) - (order[b.difficulty] ?? 9);
      case "recent":
        return (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity);
      case "number-desc":
        return numbers.get(b.id) - numbers.get(a.id);
      default:
        return 0;
    }
  }

  return [...rows].sort((a, b) => compare(a, b) || numbers.get(a.id) - numbers.get(b.id));
}

/**
 * Return a bounded page using one-based display positions.
 * Empty catalogs still have one logical page, with start and end equal to zero.
 * @param {Array} rows - Filtered and sorted catalog.
 * @param {number} page - Requested page number.
 * @param {number} size - Positive page size.
 * @returns {{rows: Array, page: number, totalPages: number, start: number, end: number}}
 */
export function catalogPage(rows, page, size = 25) {
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(totalPages, Math.max(1, Math.trunc(page) || 1));

  return {
    rows: rows.slice((current - 1) * size, current * size),
    page: current,
    totalPages,
    start: rows.length ? (current - 1) * size + 1 : 0,
    end: Math.min(current * size, rows.length),
  };
}

/**
 * Choose an unsolved problem only after authoritative history is ready.
 * @param {Array<{id: string}>} rows - Eligible problems.
 * @param {Record<string, unknown>} solved - Solve records keyed by problem ID.
 * @param {boolean} ready - Whether account history is available.
 * @param {() => number} random - Injectable random source for deterministic tests.
 * @returns {object|null} A candidate, or null when selection is unavailable.
 */
export function pickUnsolved(rows, solved, ready, random = Math.random) {
  if (!ready) return null;

  const candidates = rows.filter((p) => !Object.hasOwn(solved, p.id) || !solved[p.id]);
  return candidates[Math.floor(random() * candidates.length)] || null;
}

/**
 * Read bounded, validated local bookmarks. Invalid or inaccessible storage is
 * treated as an empty collection; this helper does not write to storage.
 * @param {Storage} storage
 * @param {string} key - Caller-provided account-scoped storage key.
 * @returns {Set<string>} Unique valid problem IDs.
 */
export function readBookmarks(storage, key) {
  try {
    const values = JSON.parse(storage.getItem(key) || "[]");
    return new Set(
      Array.isArray(values)
        ? values.filter((v) => typeof v === "string" && /^[a-z][a-z0-9-]{1,79}$/.test(v)).slice(0, 4000)
        : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * Extract unique attempted problem IDs in reverse activity order.
 * @param {Array<{id: string}>} activity - Activity in chronological order.
 * @returns {string[]} Most recent occurrence of each ID first.
 */
export function recentAttempts(activity) {
  return [
    ...new Set(
      (Array.isArray(activity) ? [...activity] : [])
        .reverse()
        .filter((a) => a && typeof a.id === "string")
        .map((a) => a.id),
    ),
  ];
}
