/**
 * The one clock (chapter 26 section 2: "All code reads the time through one function").
 *
 * A factory that needs the time takes a Clock. `systemClock` is made once, in a program's composition
 * root. Tests use the clock of @superseo/testing, which stands still until the test moves it.
 */
export interface Clock {
  now(): Date;
  /** Resolves when `ms` have passed on this clock. Rejects with the signal's reason when it is aborted. */
  wait(ms: number, signal?: AbortSignal): Promise<void>;
}

/** Tuesday 12 January 2027, 09:00 UTC: the moment of the sample organization, and where test clocks start. */
export const SAMPLE_NOW = '2027-01-12T09:00:00.000Z';

export const systemClock: Clock = {
  now: () => new Date(),
  wait: (ms, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const stop = () => {
        clearTimeout(timer);
        reject(signal?.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', stop);
        resolve();
      }, ms);
      signal?.addEventListener('abort', stop, { once: true });
    }),
};
