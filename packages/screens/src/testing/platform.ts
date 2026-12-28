/** The edges of a platform, that a test holds in its hand. */
import type { Platform } from '../define/engine.ts';
import type { PushPermission, PushRegistration, SecretStore, Unlocked } from '../platform/types.ts';

export interface FakePlatform extends Platform {
  /** What the edges were told. */
  readonly seen: {
    /** Addresses that are not ours. */
    readonly opened: string[];
    readonly title: () => string;
    /** `link` is empty for a file that was made in the page, and `text` null for any other. */
    readonly saved: { readonly name: string; readonly link: string; readonly text: string | null }[];
    readonly reloads: () => number;
    readonly asked_to_unlock: string[];
    /** How often this tab told the others that the session changed. */
    readonly told_tabs: () => number;
    /** How often this device was told to take no push any more. */
    readonly forgot_push: () => number;
    /** What this device keeps for an opening with no connection, and its secrets. */
    readonly kept: Map<string, string>;
    readonly secrets: Map<string, string>;
  };
  setOnline(is: boolean | null): void;
  /** Another tab of this browser says that the session changed. */
  tellFromAnotherTab(): void;
  /** Whether the store of the system for secrets opens. One that is locked rejects. */
  setSecretsOpen(is: boolean): void;
  /** The person or the connection is back. */
  comeBack(): void;
  /** Whether the tab would ask before it closes. */
  wouldAskBeforeLeaving(): boolean;
  setUnlock(answer: Unlocked): void;
  /** What the device says, and the address it gives. An error is what the push service answers instead. */
  setPush(permission: PushPermission, registration?: PushRegistration | Error | null): void;
  pressNotice(link: string): void;
}

export interface FakePlatformOptions {
  readonly fetch: typeof fetch;
  /** What the browser of another test page kept, for one that comes after it: a reload, or a second tab. */
  readonly tab?: Map<string, string> | undefined;
  readonly onDevice?: Map<string, string> | undefined;
  /** As a phone: a bearer in its secrets, what was read is kept, and a yes waits for the lock. */
  readonly phone?: boolean | undefined;
  readonly origin?: string | undefined;
}

export function createFakePlatform({
  fetch,
  phone = false,
  origin,
  tab = new Map(),
  onDevice = new Map(),
}: FakePlatformOptions): FakePlatform {
  const kept = new Map<string, string>();
  const secrets = new Map<string, string>(phone ? [['session', 'session-of-the-test']] : []);
  const backs = new Set<() => void>();
  const changes = new Set<() => void>();
  const pressed = new Set<(link: string) => void>();
  const asks = new Set<() => boolean>();
  const opened: string[] = [];
  const saved: { name: string; link: string; text: string | null }[] = [];
  const askedToUnlock: string[] = [];
  let title = '';
  let reloads = 0;
  let toldTabs = 0;
  let forgotPush = 0;
  let areSecretsOpen = true;
  const told = new Set<() => void>();
  let online: boolean | null = phone ? null : true;
  let unlocked: Unlocked = 'yes';
  let permission: PushPermission = 'not_asked';
  let registration: PushRegistration | Error | null = null;
  const listen =
    <Listener>(set: Set<Listener>) =>
    (one: Listener) => {
      set.add(one);
      return () => {
        set.delete(one);
      };
    };

  /** As the store of a phone that is locked. */
  const unlockedOnly = async <Value>(work: () => Value): Promise<Value> => {
    if (!areSecretsOpen) throw new Error('The store of the system is locked');
    return work();
  };
  const secretStore: SecretStore = {
    read: (name) => unlockedOnly(() => secrets.get(name) ?? null),
    write: (name, value) => unlockedOnly(() => void secrets.set(name, value)),
    clear: (name) => unlockedOnly(() => void secrets.delete(name)),
  };

  return {
    fetch,
    streamFetch: fetch,
    openSocket: null,
    tab: {
      get: (name) => tab.get(name) ?? null,
      set: (name, value) => void tab.set(name, value),
      remove: (name) => void tab.delete(name),
    },
    onDevice: phone
      ? null
      : {
          get: (name) => onDevice.get(name) ?? null,
          set: (name, value) => void onDevice.set(name, value),
          remove: (name) => void onDevice.delete(name),
          clear: () => onDevice.clear(),
        },
    tabs: {
      tell: () => {
        toldTabs += 1;
      },
      onTold: listen(told),
    },
    kept: phone
      ? {
          read: async (name) => kept.get(name) ?? null,
          write: async (name, value) => void kept.set(name, value),
          remove: async (name) => void kept.delete(name),
          clear: async () => kept.clear(),
        }
      : null,
    secrets: phone ? secretStore : null,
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
        if (registration instanceof Error) throw registration;
        return registration;
      },
      onOpened: listen(pressed),
      forget: async () => {
        forgotPush += 1;
      },
    },
    files: {
      pick: async () => null,
      save: async (file) =>
        void saved.push({
          name: file.name,
          link: 'link' in file ? file.link : '',
          text: 'text' in file ? file.text : null,
        }),
    },
    outside: {
      open: async (address) => void opened.push(address),
      go: async (address) => void opened.push(address),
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
      told_tabs: () => toldTabs,
      forgot_push: () => forgotPush,
      kept,
      secrets,
    },
    setOnline(is) {
      online = is;
      for (const changed of [...changes]) changed();
    },
    tellFromAnotherTab() {
      for (const one of [...told]) one();
    },
    setSecretsOpen(is) {
      areSecretsOpen = is;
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
