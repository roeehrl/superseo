/**
 * Everything that a page of an app stands on, made in one place: the client of the API, the session, what was read,
 * the stream, and the way from page to page. `ScreensLayout` makes one with the real edges, and a test one with
 * its own (`src/testing`).
 */
import { createApiClient } from '@superseo/api-client';
import type { Clock, Refusal } from '@superseo/api-contract/primitives';
import { directionOf, type Locale, localeEntry } from '@superseo/i18n';
import { createContext, useContext } from 'react';
import { createWords, type Words } from '../answer/words.ts';
import { type Cache, type Call, createCache } from '../data/cache.ts';
import { createLiveReader, type LiveReader } from '../live/reader.ts';
import type {
  Device,
  Files,
  KeptStore,
  Life,
  Outside,
  Push,
  RunConfig,
  SecretStore,
  SignInWay,
  TabStore,
  Unlocker,
} from '../platform/types.ts';
import { createSession, type Session } from '../session/session.ts';
import { matchAddress } from './address.ts';
import { type AppDefinition, contractOf } from './app.ts';
import { createHolds, type Holds } from './holds.ts';
import type { Router } from './router.ts';
import { createStore, type Store, type WritableStore } from './store.ts';

/** What differs between a browser, a phone and a test. */
export interface Platform {
  readonly fetch: typeof fetch;
  /** The one that gives an answer as it arrives. */
  readonly streamFetch: typeof fetch;
  readonly tab: TabStore;
  readonly kept: KeptStore | null;
  readonly secrets: SecretStore | null;
  readonly life: Life;
  readonly device: Device;
  readonly unlocker: Unlocker;
  readonly push: Push;
  readonly files: Files;
  readonly outside: Outside;
  readonly signInWay: SignInWay;
  /** The origin that this page was opened from. Null on a phone. */
  readonly origin: string | null;
}

export interface EngineOptions {
  readonly app: AppDefinition;
  readonly config: RunConfig;
  readonly platform: Platform;
  readonly router: Router;
  readonly clock: Clock;
  readonly locale: Locale;
  readonly newKey: () => string;
  readonly random?: (() => number) | undefined;
}

/** What `src/agent` hears of the stream. */
export interface AgentEar {
  intent(intent: unknown): void;
  view(view: unknown): void;
  viewGone(): void;
}

/** A person wants to leave a page with edits. It is open until they say what they want. */
export interface Leaving {
  readonly go: () => void;
}

export interface GoOptions {
  readonly replace?: boolean | undefined;
  /** An agent goes, and not the person: what the page then reads does not keep the session alive. */
  readonly by?: 'person' | 'agent' | undefined;
}

export interface Engine {
  readonly app: AppDefinition;
  readonly config: RunConfig;
  readonly platform: Platform;
  readonly clock: Clock;
  readonly router: Router;
  readonly session: Session;
  readonly cache: Cache;
  readonly live: LiveReader;
  readonly holds: Holds;
  readonly words: Words;
  readonly locale: { readonly key: Locale; readonly tag: string; readonly direction: 'ltr' | 'rtl' };
  /** One line that is said over the page, such as the organization that the person is now in. */
  readonly said: WritableStore<string | null>;
  /** Until the person went anywhere: the focus of a page that was just loaded is the browser's. */
  isFirstPage(): boolean;
  /** The name of the page that is open. */
  readonly title: WritableStore<string>;
  readonly leaving: Store<Leaving | null>;
  /** Of the router: a way back that it was about to go, with the browser's button or the phone's. */
  askToLeave(go: () => void): void;
  /** What the person allowed. A guard of the router lets go first, and then runs it. */
  readonly allowed: WritableStore<Leaving | null>;
  /** While a guard is there, `allowed` is its to run. */
  guard(): () => void;
  /** To an address of the app. With unsaved edits the person is asked first. */
  go(address: string, options?: GoOptions): void;
  back(otherwise: string): void;
  /** What the person answered. */
  leave(yes: boolean): void;
  /** The address inside this app that a link of the server names, or null where it leads out. */
  inside(link: string): string | null;
  /** To the sign-in page, and back to where the person is. `fresh`: they are signed in and prove it again. */
  signIn(options: { readonly fresh: boolean }): void;
  /** Whether a call would get through, as far as anyone knows. */
  isOffline(): boolean;
  onReachChange(changed: () => void): () => void;
  listenAs(ear: AgentEar): () => void;
  start(): Promise<void>;
  stop(): void;
}

const signInAddress = '/sign-in';

export function createEngine(options: EngineOptions): Engine {
  const { app, config, platform, router, clock } = options;
  const { life } = platform;
  const holds = createHolds();
  const said = createStore<string | null>(null);
  const title = createStore('');
  const leaving = createStore<Leaving | null>(null);
  const allowed = createStore<Leaving | null>(null);
  let guards = 0;
  const { address: firstAddress } = router.place.get();
  let hasMoved = false;
  const ears = new Set<AgentEar>();
  const stops: (() => void)[] = [];

  const session = createSession({
    server: app.server,
    apiOrigin: config.apiOrigin,
    fetch: platform.fetch,
    clock,
    tab: platform.tab,
    secrets: platform.secrets,
    kept: platform.kept,
    deviceName: platform.device.name,
  });

  const client = createApiClient({
    // One client serves both apps. What it may be asked for is typed at the hook of each screen.
    server: app.server as 'main',
    baseUrl: config.apiOrigin,
    fetch: platform.fetch,
    newKey: options.newKey,
    ...(session.bearer === undefined ? {} : { bearer: session.bearer }),
    supportSession: session.viewAs.get,
  });

  const owner = () => {
    const now = session.get();
    return now.state === 'signed_in' ? now.person.org_id : null;
  };

  function signIn({ fresh }: { fresh: boolean }): void {
    const { address } = router.place.get();
    if (address.startsWith(signInAddress)) return;
    const query = new URLSearchParams({ ...(fresh ? { fresh: 'true' } : {}), next: address });
    const move = () => router.replace(`${signInAddress}?${query}`);
    // Whoever is signed in still has their edits to lose.
    if (fresh && holds.has('dirty')) leaving.set({ go: move });
    else move();
  }

  /** The server knows best whether there is still a session. Where there is, only a fresh sign-in was wanted. */
  async function onExpired(refusal: Refusal): Promise<void> {
    const before = session.get();
    if (before.state !== 'signed_in') return;
    await session.start().catch(() => {});
    const after = session.get();
    if (after.state === 'signed_in') signIn({ fresh: true });
    else said.set(refusal.next?.text ?? null);
  }

  const cache = createCache({
    server: app.server,
    call: client.call as unknown as Call,
    clock,
    kept: platform.kept,
    contractOf: (operation) => contractOf(app, operation),
    owner,
    newKey: options.newKey,
    onExpired: (refusal) => void onExpired(refusal),
  });

  const live = createLiveReader({
    apiOrigin: config.apiOrigin,
    fetch: platform.streamFetch,
    clock,
    tab: platform.tab,
    bearer: session.bearer,
    supportSession: session.viewAs.get,
    ...(options.random === undefined ? {} : { random: options.random }),
    handlers: {
      event: cache.onEvent,
      progress: cache.onProgress,
      missed: cache.onMissed,
      intent: (intent) => {
        for (const ear of ears) ear.intent(intent);
      },
      view: (view) => {
        for (const ear of ears) ear.view(view);
      },
      viewGone: () => {
        for (const ear of ears) ear.viewGone();
      },
      // A role that was taken away ends the stream too. Who the person is now decides what they see.
      ended: () => void session.start().catch(() => {}),
    },
  });

  /** The stream belongs to a person who is signed in, and to one organization at a time. */
  let streamFor: string | null = null;
  function follow(): void {
    const now = session.get();
    const mine =
      now.state === 'signed_in' && !now.is_kept ? `${now.person.session_id} ${now.person.org_id}` : null;
    if (mine === streamFor) return;
    if (streamFor !== null) live.stop();
    streamFor = mine;
    if (mine !== null) live.start();
  }

  function isOffline(): boolean {
    const online = life.isOnline();
    if (online !== null) return !online;
    // A phone does not say. A call or the stream that did not get through does.
    return !cache.reach.get().is_reached && live.get().state !== 'live';
  }

  /** Whether the page would show the same records there: a filter takes no edits away. */
  function staysOn(address: string): boolean {
    const now = router.place.get();
    const to = matchAddress(app.screens, address);
    if (to === null || to.pattern !== now.pattern) return false;
    const records = app.screens
      .filter(({ addresses }) => addresses.includes(to.pattern))
      .flatMap(({ params }) => params)
      .filter(({ in: place, type }) => place === 'path' || type === 'id' || type === 'key');
    return records.every(({ name }) => (to.raw[name] ?? '') === (now.raw[name] ?? ''));
  }

  function go(address: string, { replace = false, by = 'person' }: GoOptions = {}): void {
    const move = () => {
      hasMoved = true;
      cache.setOpenedByAgent(by === 'agent');
      if (replace) router.replace(address);
      else router.push(address);
    };
    // A link to where the person is leads nowhere, and asks nothing.
    if (address === router.place.get().address) return;
    if (holds.has('dirty') && !staysOn(address)) leaving.set({ go: move });
    else move();
  }

  const { intl } = localeEntry(options.locale);

  return {
    app,
    config,
    platform,
    clock,
    router,
    session,
    cache,
    live,
    holds,
    said,
    title,
    isFirstPage: () => !hasMoved && router.place.get().address === firstAddress,
    leaving,
    words: createWords(options.locale, platform.device.timeZone),
    locale: { key: options.locale, tag: intl, direction: directionOf(options.locale) },
    go,

    back(otherwise) {
      const move = () => router.back(otherwise);
      if (holds.has('dirty')) leaving.set({ go: move });
      else move();
    },
    leave(yes) {
      const asked = leaving.get();
      leaving.set(null);
      if (!yes || asked === null) return;
      if (guards > 0) allowed.set(asked);
      else asked.go();
    },
    askToLeave: (go) => leaving.set({ go }),
    allowed,
    guard() {
      guards += 1;
      return () => {
        guards -= 1;
      };
    },

    inside(link) {
      if (link.startsWith('/') && !link.startsWith('//'))
        return matchAddress(app.screens, link) ? link : null;
      if (!URL.canParse(link)) return null;
      const { origin, protocol, pathname, search } = new URL(link);
      if (platform.origin === null ? protocol !== 'https:' : origin !== platform.origin) return null;
      return matchAddress(app.screens, pathname) === null ? null : `${pathname}${search}`;
    },

    signIn,
    isOffline,

    onReachChange(changed) {
      const ends = [life.onChange(changed), cache.reach.subscribe(changed), live.subscribe(changed)];
      return () => {
        for (const end of ends) end();
      };
    },

    listenAs(ear) {
      ears.add(ear);
      return () => ears.delete(ear);
    },

    async start() {
      stops.push(
        session.subscribe(follow),
        session.onOtherOwner(cache.clear),
        life.onBack(() => {
          live.wake();
          const now = session.get();
          if (now.state === 'unreachable' || (now.state === 'signed_in' && now.is_kept))
            void session.start().catch(() => {});
        }),
        platform.outside.beforeLeaving(() => holds.has('dirty')),
      );
      await session.start();
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
      live.stop();
      cache.close();
    },
  };
}

export const EngineContext = createContext<Engine | null>(null);

export function useEngine(): Engine {
  const engine = useContext(EngineContext);
  if (engine === null) throw new Error('A screen is drawn outside the layout of its app');
  return engine;
}
