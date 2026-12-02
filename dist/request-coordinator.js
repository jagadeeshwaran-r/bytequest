/**
 * In-flight request coalescing and bounded local timing samples.
 *
 * Only allowlisted read actions share work. Completed results, live updates
 * and writes are never cached.
 */
export const COALESCED_READS = new Set([
  "self",
  "profile",
  "leaderboard",
  "search",
  "followers",
  "following",
  "friend-analytics",
  "submission-list",
  "submission-history",
  "submission-read",
  "problem-authors",
]);

/**
 * Create an account-scoped request coordinator.
 *
 * Identical eligible requests share a promise only until it settles.
 * The injectable monotonic clock supports deterministic timing tests.
 */
export function createRequestCoordinator({
  clock = () => globalThis.performance?.now?.() ?? Date.now(),
} = {}) {
  const pending = new Map();
  const samples = new Map();
  let avoided = 0;

  /**
   * Produce a stable key only for simple, serializable, allowlisted reads.
   * Including the owner prevents responses being shared across accounts.
   */
  function keyFor(owner, action, body) {
    if (
      !owner ||
      !COALESCED_READS.has(action) ||
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return null;
    }

    try {
      const pairs = Object.entries(body).sort(([a], [b]) => a.localeCompare(b));
      if (
        pairs.some(
          ([, value]) =>
            (value && typeof value === "object" && !Array.isArray(value)) ||
            (Array.isArray(value) && value.some((item) => typeof item === "object")),
        )
      ) {
        return null;
      }
      return JSON.stringify([owner, action, pairs]);
    } catch {
      return null;
    }
  }

  /** Keep only the latest 50 elapsed-time measurements per action. */
  function record(action, elapsed) {
    if (!Number.isFinite(elapsed) || elapsed < 0) return;

    const values = samples.get(action) || [];
    values.push(Math.round(elapsed));
    if (values.length > 50) values.shift();
    samples.set(action, values);
  }

  /**
   * Execute a request or join an identical eligible request already in flight.
   * Failed requests are never retained, so a later retry can hit the network.
   */
  function run(action, body, owner, task) {
    const key = keyFor(owner, action, body);
    if (key && pending.has(key)) {
      avoided++;
      return pending.get(key);
    }

    const start = clock();
    const work = Promise.resolve().then(task);
    const monitored = work.then(
      (result) => {
        record(action, clock() - start);
        return result;
      },
      (error) => {
        record(action, clock() - start);
        throw error;
      },
    );

    if (!key) return monitored;

    // A completed request must not block manual refresh or hide profile changes.
    const shared = monitored.finally(() => {
      if (pending.get(key) === shared) pending.delete(key);
    });
    pending.set(key, shared);
    return shared;
  }

  /** Return a snapshot of operation counts and observed latency percentiles. */
  function metrics() {
    const output = { avoided, active: pending.size, actions: {} };
    for (const [action, items] of samples) {
      const sorted = [...items].sort((a, b) => a - b);
      output.actions[action] = {
        count: items.length,
        p50: sorted[Math.floor((sorted.length - 1) * 0.5)],
        p95: sorted[Math.floor((sorted.length - 1) * 0.95)],
      };
    }
    return output;
  }

  return {
    run,
    metrics,
    clear() {
      pending.clear();
      samples.clear();
      avoided = 0;
    },
  };
}
