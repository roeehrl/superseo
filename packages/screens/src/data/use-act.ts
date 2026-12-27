import {
  type AdminRole,
  adminRoleReaches,
  type MainRole,
  mainRoleReaches,
} from '@superseo/api-contract/manifest/access';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type Engine, useEngine } from '../define/engine.ts';
import { useStore } from '../define/store.ts';
import type { Server } from '../define/types.ts';
import { type ActCore, type ActOptions, type ActState, createAct } from './act.ts';

/** Whether a role is this one or above it. `signed_in` is anyone with a session. */
export function roleReaches(server: Server, role: string | null, lowest: string): boolean {
  if (lowest === 'signed_in' || lowest === 'anyone') return true;
  if (role === null) return false;
  return server === 'main'
    ? mainRoleReaches(role as MainRole, lowest as MainRole)
    : adminRoleReaches(role as AdminRole, lowest as AdminRole);
}

const offlineNow = (engine: Engine) => () => engine.isOffline();
/** Whether nothing gets through. Actions are off then, and nothing is queued (chapter 05 section 3). */
export function useOffline(): boolean {
  const engine = useEngine();
  return useSyncExternalStore(engine.onReachChange, offlineNow(engine), () => false);
}

/** The role of the person in this organization. Null: nobody is signed in, or they belong to none. */
export function useRole(): string | null {
  const session = useStore(useEngine().session);
  return session.state === 'signed_in' ? session.person.role : null;
}

export function useReaches(lowest: string): boolean {
  const { app } = useEngine();
  return roleReaches(app.server, useRole(), lowest);
}

/** Why a control that calls an operation is off, in words that stand beside it. Null: it is on. */
export function useWhyNot(operation: string): string | null {
  const engine = useEngine();
  const { app, words } = engine;
  const session = useStore(engine.session);
  const isOff = useOffline();
  const rule = app.operations[operation];
  if (rule === undefined) throw new Error(`There is no operation ${operation}`);
  const [effect, , lowest] = rule;
  if (session.state !== 'signed_in') return null;
  if (!roleReaches(app.server, session.person.role, lowest))
    return words('refused.role', { role: words.role(lowest) });
  if (effect !== 'READ' && session.person.view_as?.may_write === false) return words('refused.view_as');
  return isOff ? words('fault.offline') : null;
}

/** What `useAct` gives. `ActButton` and `ActAnswer` of `@superseo/screens/answer` take it as it is. */
export interface Act<Data, Input> {
  readonly operation: string;
  readonly now: ActState<Data>;
  readonly isBusy: boolean;
  /** Whether `now` is about this input. One act may serve every row of a list. */
  readonly isAbout: (input: Input) => boolean;
  /**
   * What became of this input: `now` where that is about it, and `failed` for a row that still has no answer while
   * the act went on to another one.
   */
  readonly stateOf: (input: Input) => ActState<Data>;
  /** Why the person cannot do it, or null. */
  readonly whyNot: string | null;
  /** The input that a yes would send, while it asks for one. */
  readonly asked: () => object | null;
  readonly act: (input: Input) => Promise<void>;
  readonly confirm: () => Promise<void>;
  /** Without an input, what `now` is about. */
  readonly retry: (input?: Input) => Promise<void>;
  readonly close: () => void;
}

export function useActOperation(
  operation: string,
  options: ActOptions<never, never> = {},
): Act<unknown, object> {
  const engine = useEngine();
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const [core] = useState<ActCore>(() =>
    createAct(engine, operation, () => latest.current as unknown as ActOptions<unknown>),
  );
  const now = useStore(core.store);
  // While it asks, an agent does not move the page away under the question.
  useEffect(() => (now.state === 'asks' ? engine.holds.hold('dialog') : undefined), [engine, now.state]);
  return {
    operation,
    now,
    isBusy: now.state === 'busy',
    isAbout: core.isAbout,
    stateOf: core.stateOf,
    whyNot: useWhyNot(operation),
    asked: core.asked,
    act: core.act,
    confirm: core.confirm,
    retry: core.retry,
    close: core.close,
  };
}
