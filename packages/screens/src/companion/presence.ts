/**
 * Tracks where the Companion is hosted so duplicate surfaces never collide:
 * - While the full-page `Chats` screen is open (`page > 0`), the frame suppresses the floating/docked panel.
 */
import { useEffect, useSyncExternalStore } from 'react';

interface Presence {
  readonly page: number;
}

let state: Presence = { page: 0 };
const listeners = new Set<() => void>();

function setPresence(next: Presence): void {
  state = next;
  for (const listener of listeners) listener();
}

export function useCompanionHost(kind: 'page', on = true): void {
  useEffect(() => {
    if (!on) return;
    setPresence({ ...state, [kind]: state[kind] + 1 });
    return () => setPresence({ ...state, [kind]: Math.max(0, state[kind] - 1) });
  }, [kind, on]);
}

export function useCompanionPageOpen(): boolean {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => state,
    () => state,
  );
  return now.page > 0;
}
