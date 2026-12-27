import { useEffect, useState } from 'react';
import { useStill } from './ThemeProvider.tsx';

const ease = (part: number) => 1 - (1 - part) ** 3;

/**
 * From 0 to 1 once, when the piece appears and again when `again` changes. It is 1 at once when nothing may move.
 * The time is that of the frames themselves.
 */
export function useProgress(milliseconds: number, again?: unknown): number {
  const still = useStill();
  const [part, setPart] = useState(still ? 1 : 0);
  // A new `again` is what starts it anew
  useEffect(() => {
    if (still) {
      setPart(1);
      return;
    }
    let began: number | undefined;
    let frame = requestAnimationFrame(function next(at) {
      began ??= at;
      const now = Math.min(1, (at - began) / milliseconds);
      setPart(ease(now));
      if (now < 1) frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [still, milliseconds, again]);
  return part;
}
