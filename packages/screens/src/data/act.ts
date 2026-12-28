/**
 * One act of a person, from the press to what it answered. Chapter 20 section 2, chapter 01 sections 7 and 9.
 *
 * A key belongs to an intention: the same input is tried again and confirmed with the key of its first try, so it
 * happens once however often the answer is lost. Another input, or a press after an answer, is a new one. One act may
 * serve every row of a list, so the key of each row that got no answer is held for itself.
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
  /** `show`: the screen where the result stands, with the ids of what was made. */
  | { readonly state: 'ok'; readonly data: Data; readonly show?: Answer<unknown>['show'] }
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
  /** Omit `answer.data` from the stored `ok` state (still passed to `onDone`), for single-use URLs or secrets. */
  readonly forgetsAnswer?: boolean | undefined;
  /** The operations whose answers this act changes. The stream says so too, and may be a moment later. */
  readonly refresh?: readonly string[] | undefined;
  readonly onDone?: ((data: Data, input: Input) => void) | undefined;
  /** The server took it: it is done, let go by a standing approval, or waits for a yes. Before `onDone`. */
  readonly onTaken?: ((input: Input) => void) | undefined;
  /**
   * A press while another is on its way is sent after it, and not off. For what a person sets in one go, such as
   * their own preferences.
   */
  readonly queues?: boolean | undefined;
  /** For the four operations of `OptimisticOperation`: what the readings show at once. */
  readonly shows?:
    | ((input: Input) => readonly { operation: string; change: (data: never) => unknown }[])
    | undefined;
}

export interface ActCore {
  readonly store: Store<ActState<unknown>>;
  /** Whether what `store` says is about this input: one act may serve every row of a list. */
  isAbout(input: object): boolean;
  /** What became of this input: `store` where that is about it, and `failed` for one that still has no answer. */
  stateOf(input: object): ActState<unknown>;
  /** The input that a yes to `asks` would send. Null while nothing is asked. */
  asked(): object | null;
  act(input: object): Promise<void>;
  /** Yes to `asks`: the same call with `confirm`. */
  confirm(): Promise<void>;
  /** After `failed`. Without an input, what `store` is about. */
  retry(input?: object): Promise<void>;
  /** Takes the answer away. While a call is on its way it goes on. */
  close(): void;
}

/** One intention, until there is an answer. Its input may hold a secret, and goes with the answer. */
interface Intention {
  readonly text: string;
  readonly input: object;
  readonly key: string;
  saidYes: boolean;
  /** Set while a try of it has no answer: the server may have done it, so the key has to stay. */
  fault: ApiFault | null;
  /** The person took the failure away. */
  isClosed: boolean;
  undo: () => void;
}

/** Whether the act needs a recent sign-in. `app.fresh` is made by the generator. */
function needsFresh(rule: FreshRule | undefined, input: object): boolean {
  if (rule === undefined || rule === 'always') return rule === 'always';
  const value: unknown = Reflect.get(input, rule.field);
  return !rule.not_for.some((one) => one === value);
}

const idle: ActState<unknown> = { state: 'idle' };

export function createAct(engine: Engine, operation: string, optionsNow: () => ActOptions<unknown>): ActCore {
  const { app, cache, session, platform, words } = engine;
  const store = createStore<ActState<unknown>>(idle);
  /** What `store` is about. */
  let now: Intention | null = null;
  /** Those with no answer yet, by their input. */
  const unanswered = new Map<string, Intention>();
  let queue: Intention[] = [];
  let about: string | null = null;
  const textOf = (input: object) => JSON.stringify(canonical(input));

  function intend(text: string, input: object): Intention {
    // Pressed again after no answer came: it is asked again, and the key still stands for the one act.
    const before = unanswered.get(text) ?? (now?.text === text ? now : undefined);
    const mine = before ?? {
      text,
      input,
      key: cache.newKey(),
      saidYes: false,
      fault: null,
      isClosed: false,
      undo: () => {},
    };
    mine.saidYes = false;
    mine.isClosed = false;
    return mine;
  }

  function say(state: ActState<unknown>, of: Intention | null = now): void {
    now = of;
    about = of === null || optionsNow().forgets === true ? null : of.text;
    store.set(state);
  }

  /** It has its answer. What a form sent may be secret, so nothing of its earlier tries stays either. */
  function end(state: ActState<unknown>, of: Intention): void {
    if (optionsNow().forgets === true) unanswered.clear();
    else unanswered.delete(of.text);
    say(state, of);
    now = null;
  }

  function showAtOnce(of: Intention): void {
    const shown = optionsNow().shows?.(of.input) ?? [];
    const undos = shown.map(({ operation: read, change }) =>
      cache.change(read, change as (data: unknown) => unknown),
    );
    of.undo = () => {
      for (const one of undos.toReversed()) one();
      of.undo = () => {};
    };
  }

  function fail(of: Intention, fault: ApiFault): void {
    of.fault = fault;
    unanswered.set(of.text, of);
    say({ state: 'failed', fault }, of);
  }

  async function send(mine: Intention): Promise<void> {
    const { input, key, saidYes } = mine;
    say({ state: 'busy' }, mine);
    let answer: Answer<unknown>;
    try {
      answer = await cache.call(operation, input, {
        idempotencyKey: key,
        ...(saidYes ? { confirm: true } : {}),
      });
    } catch (error) {
      mine.undo();
      if (error instanceof ApiFault) return fail(mine, error);
      end(idle, mine);
      throw error;
    }
    const { refresh = [], onDone, onTaken } = optionsNow();
    switch (answer.status) {
      case 'ok':
        end(
          (optionsNow().forgetsAnswer === true
            ? { state: 'ok', ...(answer.show === undefined ? {} : { show: answer.show }) }
            : {
                state: 'ok',
                data: answer.data,
                ...(answer.show === undefined ? {} : { show: answer.show }),
              }) as ActState<unknown>,
          mine,
        );
        cache.refresh(refresh);
        onTaken?.(input);
        onDone?.(answer.data, input);
        return;
      case 'released':
        end({ state: 'released', under: answer.released_under, data: answer.data ?? null }, mine);
        cache.refresh(refresh);
        onTaken?.(input);
        return;
      case 'pending_approval':
        end({ state: 'waits', approval: answer.approval }, mine);
        cache.refresh(refresh);
        onTaken?.(input);
        return;
      case 'needs_confirm':
        mine.undo();
        return say({ state: 'asks', would: answer.would }, mine);
      case 'refused':
        mine.undo();
        if (isAboutSignIn(answer.refusal)) return end(idle, mine);
        end({ state: 'refused', refusal: answer.refusal }, mine);
        // The page showed something that is no longer so, a hash that a person was to approve among it.
        if (['state', 'not_found', 'expired'].includes(answer.refusal.reason)) cache.refresh();
    }
  }

  /** It, and what was pressed while it was on its way. What went wrong with any of them is what is said last. */
  async function run(first: Intention): Promise<void> {
    let wrong: { readonly state: ActState<unknown>; readonly of: Intention } | null = null;
    try {
      for (let mine: Intention | undefined = first; mine !== undefined; mine = queue.shift()) {
        await send(mine);
        const state = store.get();
        if (state.state === 'failed' || state.state === 'refused') wrong = { state, of: mine };
      }
    } finally {
      for (const { undo } of queue) undo();
      queue = [];
    }
    if (wrong === null || store.get() === wrong.state) return;
    say(wrong.state, wrong.of);
    if (wrong.state.state === 'refused') now = null;
  }

  /**
   * The call that carries a yes. For an approval on a phone the lock comes just before it, each time (chapter 24
   * section 4). `before` is what stands there again when the lock was not opened: nothing was sent then.
   */
  async function sendYes(mine: Intention, before: ActState<unknown>): Promise<void> {
    if (needsLock) {
      say({ state: 'busy' }, mine);
      const answer = await platform.unlocker.unlock(words('phone.unlock')).catch(() => 'no' as const);
      if (answer !== 'yes') {
        say(answer === 'none' ? { state: 'no_lock' } : before, mine);
        // An earlier try may have been carried out, and is held for the next one.
        if (answer === 'none' || before.state === 'idle') now = null;
        return;
      }
    }
    mine.saidYes = true;
    await run(mine);
  }
  const needsLock = operation === 'approval.give' && platform.unlocker.needed;

  return {
    store,
    isAbout: (input) => about === textOf(input),
    stateOf(input) {
      const text = textOf(input);
      if (about === text) return store.get();
      const mine = unanswered.get(text);
      if (mine === undefined || mine.fault === null || mine.isClosed) return idle;
      return { state: 'failed', fault: mine.fault };
    },
    asked: () => (store.get().state === 'asks' ? (now?.input ?? null) : null),
    async act(input) {
      const text = textOf(input);
      if (store.get().state === 'busy') {
        if (optionsNow().queues !== true || (queue.at(-1) ?? now)?.text === text) return;
        const mine = intend(text, input);
        showAtOnce(mine);
        queue.push(mine);
        return;
      }
      if (needsFresh(app.fresh[operation], input) && !session.isFresh())
        return engine.signIn({ fresh: true });
      const mine = intend(text, input);
      // The lock of the phone is the confirm step of an approval, and the page shows the exact text (18b section 6.2).
      if (needsLock)
        return sendYes(mine, mine.fault === null ? idle : { state: 'failed', fault: mine.fault });
      showAtOnce(mine);
      await run(mine);
    },
    async confirm() {
      const asks = store.get();
      if (asks.state !== 'asks' || now === null) return;
      await sendYes(now, asks);
    },
    async retry(input) {
      const mine = input === undefined ? now : unanswered.get(textOf(input));
      if (store.get().state === 'busy' || mine == null || mine.fault === null) return;
      if (mine.saidYes) return sendYes(mine, { state: 'failed', fault: mine.fault });
      showAtOnce(mine);
      await run(mine);
    },
    close() {
      if (store.get().state === 'busy') return;
      if (now !== null) now.isClosed = true;
      say(idle, null);
    },
  };
}
