/**
 * The end of a job that writes no event when it finds nothing new, such as a check. The answer to the act comes before
 * its result, so the page reads the list again, every three seconds for a minute, until `isOpen` is false.
 *
 *   const { isWaiting, isLate } = useJobEnd(list, { since: asked_at, isOpen, refresh: ['connector.list'] });
 */
import { useEffect, useRef } from 'react';
import { useEngine } from '../define/engine.ts';
import type { ReadPages } from './read.ts';

const between = 3_000;
const longest = 60_000;

export interface JobEnd {
  readonly isWaiting: boolean;
  /** It takes longer than a minute. The page says so, and asks no more. */
  readonly isLate: boolean;
}

export function useJobEnd(
  read: Pick<ReadPages<never>, 'readAt'>,
  options: {
    readonly since: string | null;
    readonly isOpen: boolean;
    /** The readings that the job makes old: the list, and the record that is open beside it. */
    readonly refresh: readonly string[];
  },
): JobEnd {
  const { clock, cache } = useEngine();
  const { since, isOpen } = options;
  const isLate = isOpen && since !== null && clock.now().getTime() - Date.parse(since) >= longest;
  const isWaiting = isOpen && !isLate;
  const again = useRef(options.refresh);
  useEffect(() => {
    again.current = options.refresh;
  });
  const { readAt } = read;
  // Each reading of the list begins the next wait.
  useEffect(() => {
    if (!isWaiting) return;
    const gone = new AbortController();
    void clock.wait(between, gone.signal).then(
      () => cache.refresh(again.current),
      () => {},
    );
    return () => gone.abort();
  }, [isWaiting, clock, cache, readAt]);
  return { isWaiting, isLate };
}
