/**
 * What holds a page where it is: unsaved edits, an open dialog, a field that somebody types in, a browser session
 * that a person holds. One signal for the leave guard, for `gui.view_state_put.dirty`, and for an agent that wants
 * to show something (chapter 18a sections 5 and 6, chapter 01 section 11).
 */
import { createStore, type Store } from './store.ts';

export type HoldReason = 'dirty' | 'dialog' | 'typing' | 'session';

export interface Holds extends Store<readonly HoldReason[]> {
  /** Until the function that comes back is called. Two forms with edits hold twice. */
  hold(reason: HoldReason): () => void;
  has(reason: HoldReason): boolean;
}

const order: readonly HoldReason[] = ['typing', 'dialog', 'dirty', 'session'];

export function createHolds(): Holds {
  const held = new Map<symbol, HoldReason>();
  const store = createStore<readonly HoldReason[]>([]);
  const tell = () => {
    const reasons = new Set(held.values());
    const next = order.filter((reason) => reasons.has(reason));
    if (next.join() !== store.get().join()) store.set(next);
  };
  return {
    get: store.get,
    subscribe: store.subscribe,
    has: (reason) => store.get().includes(reason),
    hold(reason) {
      const key = Symbol(reason);
      held.set(key, reason);
      tell();
      return () => {
        held.delete(key);
        tell();
      };
    },
  };
}
