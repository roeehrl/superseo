import { type Clock, SAMPLE_NOW } from '@superseo/api-contract/primitives';

export interface TestClock extends Clock {
  /** Moves forward by `ms`. Every wait that falls due on the way resolves, in order, at its own time. */
  advance(ms: number): Promise<void>;
  /** Moves forward to a moment. */
  advanceTo(at: Date | string): Promise<void>;
  /** Puts the clock at any moment, also an earlier one, and leaves the waits alone. */
  set(at: Date | string): void;
  /** How many waits have not come due. */
  readonly waiting: number;
}

interface Waiter {
  due: number;
  resolve(): void;
}

/** A clock that stands still until the test moves it. It starts at the moment of the sample organization. */
export function createTestClock(start: Date | string = SAMPLE_NOW): TestClock {
  let current = moment(start);
  const waiters = new Set<Waiter>();

  async function advanceTo(at: Date | string): Promise<void> {
    const target = moment(at);
    if (target < current) throw new Error('advanceTo does not go back. Use set.');
    for (;;) {
      const next = [...waiters].filter((w) => w.due <= target).sort((a, b) => a.due - b.due)[0];
      if (next === undefined) break;
      waiters.delete(next);
      current = Math.max(current, next.due);
      next.resolve();
      await settle();
    }
    current = target;
  }

  return {
    now: () => new Date(current),
    wait(ms, signal) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(signal.reason);
          return;
        }
        if (ms <= 0) {
          resolve();
          return;
        }
        const stop = () => {
          waiters.delete(waiter);
          reject(signal?.reason);
        };
        const waiter: Waiter = {
          due: current + ms,
          resolve() {
            signal?.removeEventListener('abort', stop);
            resolve();
          },
        };
        waiters.add(waiter);
        signal?.addEventListener('abort', stop, { once: true });
      });
    },
    advance: (ms) => advanceTo(new Date(current + ms)),
    advanceTo,
    set(at) {
      current = moment(at);
    },
    get waiting() {
      return waiters.size;
    },
  };
}

function moment(at: Date | string): number {
  const ms = new Date(at).getTime();
  if (Number.isNaN(ms)) throw new Error(`Not a moment: ${at}`);
  return ms;
}

/** Lets the code that was waiting run on, so that a wait it starts next is counted too. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

export const minutes = (n: number) => n * 60_000;
export const hours = (n: number) => minutes(n * 60);
export const days = (n: number) => hours(n * 24);
