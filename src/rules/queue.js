/**
 * Deduplicating async action queue with bounded concurrency.
 * Pure (no browser APIs) so it can be unit-tested.
 */
export function createActionQueue({ handler, concurrency = 4, maxPending = 200, onError = () => {} }) {
  const activeKeys = new Set();
  const pending = new Map(); // key -> payload
  let active = 0;
  let dropped = 0;
  let processed = 0;
  let failed = 0;
  let idleResolvers = [];

  function pump() {
    while (active < concurrency && pending.size > 0) {
      const [key, payload] = pending.entries().next().value;
      pending.delete(key);
      active += 1;
      activeKeys.add(key);
      Promise.resolve()
        .then(() => handler(payload, key))
        .then(
          () => {
            processed += 1;
          },
          (err) => {
            failed += 1;
            onError(err, payload, key);
          },
        )
        .finally(() => {
          active -= 1;
          activeKeys.delete(key);
          pump();
          if (active === 0 && pending.size === 0) {
            const resolvers = idleResolvers;
            idleResolvers = [];
            for (const resolve of resolvers) resolve();
          }
        });
    }
  }

  return {
    enqueue(key, payload) {
      if (activeKeys.has(key) || pending.has(key)) return false;
      if (pending.size >= maxPending) {
        dropped += 1;
        return false;
      }
      pending.set(key, payload);
      pump();
      return true;
    },
    clearPending() {
      const dropped = pending.size;
      pending.clear();
      if (active === 0) {
        const resolvers = idleResolvers;
        idleResolvers = [];
        for (const resolve of resolvers) resolve();
      }
      return dropped;
    },
    idle() {
      if (active === 0 && pending.size === 0) return Promise.resolve();
      return new Promise((resolve) => idleResolvers.push(resolve));
    },
    stats() {
      return { active, pending: pending.size, processed, failed, dropped };
    },
  };
}
