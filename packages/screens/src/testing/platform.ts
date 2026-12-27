/** The edges of a platform, that a test holds in its hand. */
import type { Platform } from '../define/engine.ts';
import type { PushPermission, PushRegistration, Unlocked } from '../platform/types.ts';

export interface FakePlatform extends Platform {
  /** What the edges were told. */
  readonly seen: {
    /** Addresses that are not ours. */
    readonly opened: string[];
    readonly title: () => string;
    readonly saved: { readonly name: string; readonly link: string }[];
    readonly reloads: () => number;
    readonly asked_to_unlock: string[];
    /** What this device keeps for an opening with no connection, and its secrets. */
    readonly kept: Map<string, string>;
    readonly secrets: Map<string, string>;
  };
  setOnline(is: boolean | null): void;
  /** The person or the connection is back. */
  comeBack(): void;
  /** Whether the tab would ask before it closes. */
  wouldAskBeforeLeaving(): boolean;
  setUnlock(answer: Unlocked): void;
  setPush(permission: PushPermission, registration?: PushRegistration | null): void;
  pressNotice(link: string): void;
}

export interface FakePlatformOptions {
  readonly fetch: typeof fetch;
  /** As a phone: a bearer in its secrets, what was read is kept, and a yes waits for the lock. */
  readonly phone?: boolean | undefined;
  readonly origin?: string | undefined;
}

export function createFakePlatform({ fetch, phone = false, origin }: FakePlatformOptions): FakePlatform {
  const tab = new Map<string, string>();
  const kept = new Map<string, string>();
  const secrets = new Map<string, string>(phone ? [['session', 'session-of-the-test']] : []);
  const backs = new Set<() => void>();
  const changes = new Set<() => void>();
  const pressed = new Set<(link: string) => void>();
  const asks = new Set<() => boolean>();
  const opened: string[] = [];
  const saved: { name: string; link: string }[] = [];
  const askedToUnlock: string[] = [];
  let title = '';
  let reloads = 0;
  let online: boolean | null = phone ? null : true;
  let unlocked: Unlocked = 'yes';
  let permission: PushPermission = 'not_asked';
  let registration: PushRegistration | null = null;
  const listen =
    <Listener>(set: Set<Listener>) =>
    (one: Listener) => {
      set.add(one);
      return () => {
        set.delete(one);
      };
    };

  return {
    fetch,
    streamFetch: fetch,
    tab: {
      get: (name) => tab.get(name) ?? null,
      set: (name, value) => void tab.set(name, value),
      remove: (name) => void tab.delete(name),
    },
    kept: phone
      ? {
          read: async (name) => kept.get(name) ?? null,
          write: async (name, value) => void kept.set(name, value),
          clear: async () => kept.clear(),
        }
      : null,
    secrets: phone
      ? {
          read: async (name) => secrets.get(name) ?? null,
          write: async (name, value) => void secrets.set(name, value),
          clear: async (name) => void secrets.delete(name),
        }
      : null,
    life: { isOnline: () => online, isSeen: () => true, onBack: listen(backs), onChange: listen(changes) },
    device: { name: phone ? 'Sample phone' : 'Sample browser', locales: ['en'], timeZone: 'UTC' },
    unlocker: {
      needed: phone,
      async unlock(reason) {
        askedToUnlock.push(reason);
        return unlocked;
      },
    },
    push: {
      permission: async () => permission,
      async register() {
        if (registration !== null) permission = 'yes';
        return registration;
      },
      onOpened: listen(pressed),
      forget: async () => {},
    },
    files: {
      pick: async () => null,
      save: async ({ name, link }) => void saved.push({ name, link }),
    },
    outside: {
      open: async (address) => void opened.push(address),
      beforeLeaving: listen(asks),
      setTitle(now) {
        title = now;
      },
      focusTitle() {
        const heading = document.querySelector<HTMLElement>('h1');
        heading?.setAttribute('tabindex', '-1');
        heading?.focus();
      },
      reload() {
        reloads += 1;
      },
    },
    signInWay: phone
      ? {
          kind: 'phone',
          leaveFor: () => {
            throw new Error('A phone does not leave the app');
          },
          withGoogle: async () => ({ code: 'code-of-the-test', verifier: 'verifier-of-the-test' }),
        }
      : {
          kind: 'browser',
          leaveFor: (address) => void opened.push(address),
          withGoogle: async () => null,
        },
    origin: phone ? null : (origin ?? 'https://app.superseo.test'),
    seen: {
      opened,
      title: () => title,
      saved,
      reloads: () => reloads,
      asked_to_unlock: askedToUnlock,
      kept,
      secrets,
    },
    setOnline(is) {
      online = is;
      for (const changed of [...changes]) changed();
    },
    comeBack() {
      for (const back of [...backs]) back();
    },
    wouldAskBeforeLeaving: () => [...asks].some((ask) => ask()),
    setUnlock(answer) {
      unlocked = answer;
    },
    setPush(now, device = null) {
      permission = now;
      registration = device;
    },
    pressNotice(link) {
      for (const one of [...pressed]) one(link);
    },
  };
}
