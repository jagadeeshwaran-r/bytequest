/**
 * Coalesce visual work into one frame while keeping state and persistence
 * synchronous at the call site. Explicit screen loads may flush immediately.
 */
export function createFrameTask(render, {
  request = callback => globalThis.requestAnimationFrame(callback),
  cancel = handle => globalThis.cancelAnimationFrame(handle),
} = {}) {
  let pending = null;
  let generation = 0;
  function schedule() {
    if (pending !== null) return;
    const ticket = ++generation;
    pending = request(() => {
      if (ticket !== generation) return;
      pending = null;
      render();
    });
  }
  function flush() {
    generation++;
    if (pending !== null) cancel(pending);
    pending = null;
    render();
  }
  return { schedule, flush };
}

/**
 * Exact public-catalog comparison, including revision, order and test inputs.
 * A failed UI update must not mark its payload as successfully applied.
 */
export function createCatalogSnapshot() {
  let previous = null;
  return {
    prepare(rows) {
      const signature = JSON.stringify(rows);
      return { changed: signature !== previous, signature };
    },
    commit(signature) {
      previous = signature;
    },
  };
}
