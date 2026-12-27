import { useEffect, useState } from 'react';
import { useEngine } from '../../define/engine.ts';
import { type Health, readHealth } from './health.ts';

/** Read when the page opens, and again when the person or the connection is back. Null until the first answer. */
export function useHealth(): Health | null {
  const engine = useEngine();
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    let isHere = true;
    const check = () =>
      void readHealth(engine).then((found) => {
        if (isHere) setHealth(found);
      });
    check();
    const stop = engine.platform.life.onBack(check);
    return () => {
      isHere = false;
      stop();
    };
  }, [engine]);
  return health;
}
