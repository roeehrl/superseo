/** The checker outside the platform that pages when the worker falls silent. Chapter 25 section 9. */
import type { Clock } from '@superseo/api-contract/primitives';

/** The same interface as `createHeartbeatChecker` of the worker. */
export function createFakeHeartbeatChecker(clock: Clock) {
  const beats: Date[] = [];
  let up = true;
  return {
    /** When it was told that the worker is alive. */
    beats: beats as readonly Date[],
    /** From now on it does not answer, or it does again. */
    answers(next: boolean): void {
      up = next;
    },
    async beat(): Promise<void> {
      if (!up) throw new Error('The heartbeat checker did not answer');
      beats.push(clock.now());
    },
  };
}
export type FakeHeartbeatChecker = ReturnType<typeof createFakeHeartbeatChecker>;
