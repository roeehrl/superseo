import type { Life } from '../types.ts';

function on(target: EventTarget, names: readonly string[], work: () => void): () => void {
  for (const name of names) target.addEventListener(name, work);
  return () => {
    for (const name of names) target.removeEventListener(name, work);
  };
}

export const life: Life = {
  /** A browser is sure of `false` only: `true` says that there is a network, and not that it leads anywhere. */
  isOnline: () => navigator.onLine,
  onBack(back) {
    const seen = on(document, ['visibilitychange'], () => {
      if (document.visibilityState === 'visible') back();
    });
    const online = on(window, ['online'], back);
    return () => {
      seen();
      online();
    };
  },
  onChange: (changed) => on(window, ['online', 'offline'], changed),
  isSeen: () => document.visibilityState !== 'hidden',
};
