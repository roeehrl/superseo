/**
 * One act of a person, from the press to what it answered. Chapter 20 section 2, chapter 01 sections 7 and 9.
 *
 * A key belongs to an intention: the same input is tried again and confirmed with the key of its first try, so it
 * happens once however often the answer is lost. Another input, or a press after an answer, is a new one.
 */
import { ApiFault } from '@superseo/api-client';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import type { FreshRule } from '../define/app.ts';
import type { Engine } from '../define/engine.ts';
import { createStore, type Store } from '../define/store.ts';
import { canonical, isAboutSignIn } from './cache.ts';

type Status<Name extends string> = Extract<Answer<unknown>, { status: Name }>;

export type ActState<Data> =
  | { readonly state: 'idle' }
  | { readonly state: 'busy' }
  /** Nothing happened yet: `would` says what a yes does. */
  | { readonly state: 'asks'; readonly would: Status<'needs_confirm'>['would'] }
  | { readonly state: 'ok'; readonly data: Data }
  | {
      readonly state: 'released';
      readonly under: Status<'released'>['released_under'];
      readonly data: Data | null;
    }
  | { readonly state: 'waits'; readonly approval: Status<'pending_approval'>['approval'] }
  | { readonly state: 'refused'; readonly refusal: Refusal }
  /** No answer came, so nobody knows whether it happened. Retry asks with the same key. */
  | { readonly state: 'failed'; readonly fault: ApiFault }
  /** The phone has no lock that could prove who holds it. */
  | { readonly state: 'no_lock' };

/** The only lines whose effect may be shown before the answer: the person's own, and none that leaves. */
export type OptimisticOperation =
  'notification.read_mark' | 'notification.snooze' | 'gui.prefs_set' | 'task.snooze';

export interface ActOptions<Data, Input = object> {
  /** Of a form, whose input may hold a secret: nothing of it is remembered once it was answered. */
  readonly forgets?: boolean | undefined;
  /** The operations whose answers this act changes. The stream says so too, and may be a moment later. */
  readonly refresh?: readonly string[] | undefined;
  readonly onDone?: ((data: Data, input: Input) => void) | undefined;
  /** For the four operations of `OptimisticOperation`: what the readings show at once. */
  readonly shows?:
    | ((input: Input) => readonly { operation: string; change: (data: never) => unknown }[])
    | undefined;
}

export interface ActCore {
  readonly store: Store<ActState<unknown>>;
  /** Whether what `store` says is about this input: one act may serve every row of a list. */
  isAbout(input: object): boolean;
  act(input: object): Promise<void>;
  /** Yes to `asks`: the same call with `confirm`. */
  confirm(): Promise<void>;
  /** After `failed`. */
  retry(): Promise<void>;
  /** Takes the answer away. While a call is on its way it goes on. */
  close(): void;
}

/** Whether the act needs a recent sign-in. `app.fresh` is made by the generator. */
function needsFresh(rule: FreshRule | undefined, input: object): boolean {
  if (rule === undefined || rule === 'always') return rule === 'always';
  const value: unknown = Reflect.get(input, rule.field);
  return !rule.not_for.some((one) => one === value);
}

const isFinal = (state: ActState<unknown>['state']) =>
  state !== 'busy' && state !== 'asks' && state !== 'failed';

export function createAct(engine: Engine, operation: string, optionsNow: () => ActOptions<unknown>): ActCore {
  const { app, cache, session, platform, words } = engine;
  const store = createStore<ActState<unknown>>({ state: 'idle' });
  /** The act that is not over. Its input may hold a secret, and goes as soon as there is an answer. */
  let held: {
    readonly text: string;
    readonly input: object;
    readonly key: string;
    said_yes: boolean;
  } | null = null;
  let undo: () => void = () => {};
  let about: string | null = null;
  const textOf = (input: object) => JSON.stringify(canonical(input));

  function end(state: ActState<unknown>): void {
    if (isFinal(state.state)) held = null;
    store.set(state);
  }

  function showAtOnce(input: object): void {
    const shown = optionsNow().shows?.(input) ?? [];
    const undos = shown.map(({ operation: read, change }) =>
      cache.change(read, change as (data: unknown) => unknown),
    );
    undo = () => {
      for (const one of undos.toReversed()) one();
      undo = () => {};
    };
  }

  async function send(): Promise<void> {
    if (held === null) return;
    const { input, key, said_yes: confirm } = held;
    store.set({ state: 'busy' });
    let answer: Answer<unknown>;
    try {
      answer = await cache.call(operation, input, {
        idempotencyKey: key,
        ...(confirm ? { confirm: true } : {}),
      });
    } catch (error) {
      undo();
      if (error instanceof ApiFault) return end({ state: 'failed', fault: error });
      end({ state: 'idle' });
      throw error;
    }
    const { refresh, onDone } = optionsNow();
    switch (answer.status) {
      case 'ok':
        end({ state: 'ok', data: answer.data });
        cache.refresh(refresh ?? []);
        onDone?.(answer.data, input);
        return;
      case 'released':
        end({ state: 'released', under: answer.released_under, data: answer.data ?? null });
        cache.refresh(refresh ?? []);
        return;
      case 'pending_approval':
        end({ state: 'waits', approval: answer.approval });
        cache.refresh(refresh ?? []);
        return;
      case 'needs_confirm':
        undo();
        return end({ state: 'asks', would: answer.would });
      case 'refused':
        undo();
        if (isAboutSignIn(answer.refusal)) return end({ state: 'idle' });
        end({ state: 'refused', refusal: answer.refusal });
        // The page showed something that is no longer so, a hash that a person was to approve among it.
        if (['state', 'not_found', 'expired'].includes(answer.refusal.reason)) cache.refresh();
    }
  }

  return {
    store,
    isAbout: (input) => about === textOf(input),
    async act(input) {
      if (store.get().state === 'busy') return;
      if (needsFresh(app.fresh[operation], input) && !session.isFresh())
        return engine.signIn({ fresh: true });
      const text = textOf(input);
      about = optionsNow().forgets === true ? null : text;
      // Pressed again after no answer came: it is asked again, and the key still stands for the one act.
      if (held?.text === text) held.said_yes = false;
      else held = { text, input, key: cache.newKey(), said_yes: false };
      if (operation === 'approval.give' && platform.unlocker.needed) {
        store.set({ state: 'busy' });
        const answer = await platform.unlocker.unlock(words('phone.unlock')).catch(() => 'no' as const);
        if (answer !== 'yes') return end({ state: answer === 'none' ? 'no_lock' : 'idle' });
      }
      showAtOnce(input);
      await send();
    },
    async confirm() {
      if (store.get().state !== 'asks' || held === null) return;
      held.said_yes = true;
      await send();
    },
    async retry() {
      if (store.get().state !== 'failed' || held === null) return;
      showAtOnce(held.input);
      await send();
    },
    close() {
      if (store.get().state === 'busy') return;
      held = null;
      store.set({ state: 'idle' });
    },
  };
}
