/**
 * The end of a job that writes no event when it finds nothing new, such as a check. Nothing polls (18a section 6): the
 * job tells the stream that work went on for its record, and the stream makes the readings old. So the page reads once
 * when it begins to wait, for a job that ended before it did, then when the stream says so, and a last time after a
 * minute, for a stream that was away.
 *
 *   const { isWaiting, isLate } = useJobEnd({
 *     since: asked_at, isOpen, records: [{ kind: 'connection', id }], refresh: ['connection.list'],
 *   });
 */
import { useEffect, useRef, useState } from 'react';
import { useEngine } from '../define/engine.ts';
import type { RecordRef } from './events.ts';

const longest = 60_000;

export interface JobEnd {
  readonly isWaiting: boolean;
  /** It takes longer than a minute. The page says so, and what comes after is still shown. */
  readonly isLate: boolean;
}

export function useJobEnd(options: {
  /** When the job was asked for. Null: none was. */
  readonly since: string | null;
  /** Its result is not in what was read yet. */
  readonly isOpen: boolean;
  /** What the job works on, by the names that the stream uses. */
  readonly records: readonly RecordRef[];
  /** The readings that the job makes old: the list, and the record that is open beside it. */
  readonly refresh: readonly string[];
}): JobEnd {
  const { clock, cache } = useEngine();
  const { since, isOpen } = options;
  const [lateOf, setLateOf] = useState<string | null>(null);
  const given = useRef(options);
  useEffect(() => {
    given.current = options;
  });
  useEffect(() => {
    if (!isOpen || since === null) return;
    const { records, refresh } = given.current;
    const gone = new AbortController();
    const leave = cache.follow(records, refresh);
    cache.refresh(refresh);
    void clock.wait(longest, gone.signal).then(
      () => {
        cache.refresh(refresh);
        setLateOf(since);
      },
      () => {},
    );
    return () => {
      gone.abort();
      leave();
    };
  }, [isOpen, since, clock, cache]);
  const isLate = isOpen && since !== null && lateOf === since;
  return { isWaiting: isOpen && !isLate, isLate };
}
