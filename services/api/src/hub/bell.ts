/** Waits for a ring, for a time or for an end, whichever is first. A ring while nobody waits is kept. */
import type { Clock } from '@superseo/api-contract/primitives';

export interface Bell {
  ring(): void;
  wait(ms: number, signal: AbortSignal): Promise<'rung' | 'time' | 'ended'>;
}

export function createBell(clock: Clock): Bell {
  let rung = false;
  let wake: (() => void) | null = null;
  return {
    ring() {
      rung = true;
      wake?.();
    },
    async wait(ms, signal) {
      if (signal.aborted) return 'ended';
      if (!rung) {
        const stop = new AbortController();
        const end = () => stop.abort();
        signal.addEventListener('abort', end, { once: true });
        const ring = new Promise<void>((resolve) => {
          wake = resolve;
        });
        // The wait rejects only because it was stopped, by the ring or by the end.
        await Promise.race([ring, clock.wait(ms, stop.signal).catch(() => {})]);
        wake = null;
        stop.abort();
        signal.removeEventListener('abort', end);
        if (signal.aborted) return 'ended';
      }
      const was = rung;
      rung = false;
      return was ? 'rung' : 'time';
    },
  };
}
