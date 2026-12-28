import { useEffect } from 'react';
import type { ReadPages } from './read.ts';

/**
 * Reads a list to its end, for a figure that is about all of it. Whether all of it is here: until then a page says no
 * number. A page that did not come stops it, and its Retry or the next reading goes on.
 */
export function useEveryPage(
  list: Pick<ReadPages<never>, 'state' | 'hasMore' | 'isReadingMore' | 'moreFault' | 'more'>,
): boolean {
  const { state, hasMore, isReadingMore, moreFault, more } = list;
  const goesOn = hasMore && !isReadingMore && moreFault === null;
  useEffect(() => {
    if (goesOn) more();
  }, [goesOn, more]);
  return state === 'ready' && !hasMore;
}
