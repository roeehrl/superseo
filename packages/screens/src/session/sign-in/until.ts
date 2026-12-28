/** How long until a moment, second by second, for the count-down of a link (chapter 18a section 7.1). */
import { useEffect, useState } from 'react';
import { useEngine } from '../../define/engine.ts';

const second = 1000;

/** In milliseconds. Zero once the moment has come, and for none. */
export function useTimeUntil(at: string | null): number {
  const { clock } = useEngine();
  const leftOf = () => (at === null ? 0 : Math.max(0, new Date(at).getTime() - clock.now().getTime()));
  const [, setTicks] = useState(0);
  const left = leftOf();
  const isOver = left === 0;
  useEffect(() => {
    if (at === null || isOver) return;
    const stop = new AbortController();
    const tick = async () => {
      while (!stop.signal.aborted) {
        await clock.wait(second, stop.signal);
        setTicks((count) => count + 1);
      }
    };
    tick().catch(() => {});
    return () => stop.abort();
  }, [at, clock, isOver]);
  return left;
}
