/** @superseo/testing depends on this package, so its clock is not at hand here. */
import type { Clock } from '@superseo/api-contract/primitives';

export function createClock() {
  let now = Date.parse('2027-01-12T09:00:00.000Z');
  const waits = new Set<{ due: number; done(): void }>();
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  const clock: Clock = {
    now: () => new Date(now),
    wait: (ms, signal) =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const wait = { due: now + ms, done: resolve };
        waits.add(wait);
        signal?.addEventListener('abort', () => {
          waits.delete(wait);
          reject(signal.reason);
        });
      }),
  };
  return {
    ...clock,
    settle,
    async advance(ms: number) {
      const until = now + ms;
      for (;;) {
        await settle();
        const next = [...waits].filter(({ due }) => due <= until).sort((a, b) => a.due - b.due)[0];
        if (next === undefined) break;
        waits.delete(next);
        now = Math.max(now, next.due);
        next.done();
      }
      now = until;
      await settle();
    },
  };
}
