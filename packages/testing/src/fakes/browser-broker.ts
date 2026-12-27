/**
 * A broker of browser sessions: the cloud's, or the one in a runner. It dials in over a real WebSocket and
 * speaks the whole protocol of @superseo/browser-protocol, with no browser behind it. By itself it takes a
 * session and brings it up, answers a step with an empty page, and closes with a write-back and a film. A test
 * changes any answer with `on`, and reports whatever a page would do.
 *
 * It dials again after a drop, by the clock that it is given.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import {
  type ApiAskName,
  type ApiAsks,
  type ArgsOf,
  type ArgsTo,
  type BrokerAskName,
  type BrokerAsks,
  createMachineLink,
  type Dialer,
  FaultError,
  type Handlers,
  type Hands,
  type HeldSession,
  type Holds,
  isSignedBy,
  type KeyPair,
  type LinkState,
  type MachineAbout,
  messageBytesMost,
  newIdentityKey,
  newSealingKey,
  type OpenSocket,
  type PinnedPassKey,
  passClaimsSchema,
  type SessionToOpen,
  trustPassKeys,
  type Welcome,
} from '@superseo/browser-protocol';
import { WebSocket } from 'ws';
import type { z } from 'zod';

/** A socket of the library `ws`. A runner opens its own the same way. */
export const openWithWs: OpenSocket = (url, protocol, events) => {
  const socket = new WebSocket(url, protocol, { maxPayload: messageBytesMost });
  let isOver = false;
  const closed = (code: number) => {
    if (isOver) return;
    isOver = true;
    events.closed(code);
  };
  socket.on('message', (data) => events.message(String(data)));
  socket.on('close', closed);
  // It is followed by `close` once the socket was open, and by nothing when it never was.
  socket.on('error', () => closed(1006));
  return {
    send: (text) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(text);
    },
    close: (code, reason) => {
      if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
      else socket.close(code, reason);
    },
  };
};

export interface FakeSession {
  readonly open: SessionToOpen;
  hands: Hands;
  /** The site changed the sign-in since the copy was made. */
  cookies_changed: boolean;
  signed_in_here: boolean;
  /** The number of its last step. */
  steps: number;
  /** What each write did, by its key. */
  readonly written: Map<string, { outcome: 'done'; url: string | null; step: number }>;
}

export interface FakeBrokerOptions {
  readonly dialer: Dialer;
  /** The main server of the test: `http://127.0.0.1:<port>`. */
  readonly origin: string;
  readonly clock: Clock;
  readonly newId: () => string;
  /** Kept by a machine through its restarts. Left out: new ones. */
  readonly identity?: KeyPair;
  readonly sealing?: KeyPair;
  /** A runner that has never been enrolled. */
  readonly enroll_code?: string;
  readonly about?: Partial<MachineAbout>;
  readonly holds?: Holds;
}

type SentLine = ArgsTo<ApiAsks, 'step'>['line'];
type Handler<Name extends BrokerAskName> = (
  args: ArgsOf<BrokerAsks, Name>,
  id: string,
) => Promise<z.input<BrokerAsks[Name]['answer']>> | z.input<BrokerAsks[Name]['answer']>;

/** One white point. */
const picture =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export function createFakeBroker(options: FakeBrokerOptions) {
  const { clock, dialer } = options;
  const identity = options.identity ?? newIdentityKey();
  const sealing = options.sealing ?? newSealingKey();
  const holds: Holds = options.holds ?? { profile_ids: [], vault_entry_ids: [], recording_ids: [] };

  const asked: { [Name in BrokerAskName]: { name: Name; args: ArgsOf<BrokerAsks, Name> } }[BrokerAskName][] =
    [];
  const sessions = new Map<string, FakeSession>();
  /** Sessions whose browser crashed while nobody listened. */
  const crashed: HeldSession[] = [];
  const passes = new Set<string>();
  const states: LinkState[] = [];
  const faults: unknown[] = [];
  let welcome: Welcome | null = null;
  /** Its first welcome counts as its enrolment. Later keys have to be vouched for. */
  let passKeys: readonly PinnedPassKey[] = [];
  let isCut = false;
  let cutSocket: () => void = () => {};
  const lives = new Set<string>();
  let frames = 0;

  const settings = {
    /** A session that was opened reports by itself that it runs. */
    comes_up: true,
    /** A session that has to close does so by itself. */
    closes: true,
    /** How many sessions it takes at once. It says so in its dial-in and with each beat. */
    sessions_most: 2 as number | null,
    /** It was told to stop: it ends what it has and takes nothing new. */
    is_draining: false,
  };

  /** Sessions that are closing, and those among them whose browser is gone and whose end is not told yet. */
  const closing = new Set<string>();
  const freed = new Set<string>();
  const room = () => ({ sessions_most: settings.sessions_most, is_draining: settings.is_draining });
  const hasRoom = (id: string) =>
    !settings.is_draining &&
    (sessions.has(id) ||
      settings.sessions_most === null ||
      sessions.size - freed.size < settings.sessions_most);
  const own = (id: string): FakeSession => {
    const session = sessions.get(id);
    if (session === undefined) throw new FaultError('no_session', 'There is no such session here');
    return session;
  };
  const now = () => clock.now().toISOString();

  /** The pass as a real broker reads it, except that it keeps no list of its own. */
  function checkPass({ pass, session_id, org_id }: SessionToOpen): void {
    const refused = (why: string) => new FaultError('pass_refused', why);
    const [head = '', body = '', signature = ''] = pass.split('.');
    const read = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const { kid } = read(head) as { kid?: string };
    const key = passKeys.find(({ id }) => id === kid);
    const proof = Buffer.from(signature, 'base64url').toString('base64');
    if (key === undefined || !isSignedBy(Buffer.from(key.public_key, 'base64'), `${head}.${body}`, proof)) {
      throw refused('The pass is not signed by the platform');
    }
    const claims = passClaimsSchema.parse(read(body));
    const mine = dialer === 'broker' ? 'cloud' : `runner:${welcome?.runner?.id}`;
    if (claims.aud !== mine) throw refused('The pass is for another place');
    if (claims.session_id !== session_id || claims.org_id !== org_id) {
      throw refused('The pass is for another session');
    }
    if (claims.exp * 1000 <= clock.now().getTime()) throw refused('The pass has run out');
    if (passes.has(claims.jti)) throw refused('The pass was used before');
    passes.add(claims.jti);
  }

  /** Reports go out in the background, as from a machine: the answer to the platform does not wait for them. */
  const aside = (work: Promise<unknown>) => {
    work.catch((error: unknown) => faults.push(error));
  };

  async function close(id: string): Promise<void> {
    const session = sessions.get(id);
    if (session === undefined || closing.has(id)) return;
    closing.add(id);
    // The platform may refuse what it says of a session that is over there. The browser is gone all the same.
    try {
      const { profile, recording_id } = session.open;
      let profile_lost = false;
      if (profile !== null && (session.cookies_changed || session.signed_in_here)) {
        const saved = await link.report('profile_save', {
          session_id: id,
          profile_id: profile.id,
          signed_in_here: session.signed_in_here,
        });
        profile_lost = !saved.may && session.cookies_changed;
      }
      const film = { recording_id, content_type: 'video/webm', size_bytes: 1000, duration_ms: 5000 };
      if (dialer === 'broker') {
        const { recording_id: _, duration_ms: __, ...file } = film;
        await link.report('recording_upload', {
          session_id: id,
          recording_id,
          ...file,
          content_type: 'video/webm',
        });
      }
      // As a machine does it: the place is free before the platform hears of the end and gives it to the next.
      freed.add(id);
      await link.report('closed', {
        session_id: id,
        profile_lost,
        recording: { ...film, ended_at: now() },
      });
    } finally {
      sessions.delete(id);
      freed.delete(id);
      closing.delete(id);
    }
  }

  const answers: { [Name in BrokerAskName]: Handler<Name> } = {
    beat: () => ({ health: { sessions: sessions.size }, sessions: heldSessions(), ...room() }),
    session_room: ({ session_id }) => ({ has_room: hasRoom(session_id), ...room() }),
    session_open(open) {
      checkPass(open);
      if (!hasRoom(open.session_id)) throw new FaultError('limit', 'There is no room for another session');
      sessions.set(open.session_id, {
        open,
        hands: 'agent',
        cookies_changed: false,
        signed_in_here: false,
        steps: 0,
        written: new Map(),
      });
      if (settings.comes_up) aside(link.report('session_running', { session_id: open.session_id }));
      return {};
    },
    read({ session_id, step }) {
      const session = own(session_id);
      if (session.hands !== 'agent') throw new FaultError('state', 'A person has the keyboard');
      session.steps += 1;
      const url = 'address' in step ? step.address : (session.open.start_at ?? 'about:blank');
      return {
        url,
        title: 'An empty page',
        tree: 'document "An empty page"',
        element_count: 1,
        is_cut: false,
        tabs: 1,
        wall: null,
        step: session.steps,
      };
    },
    /** What the page shows of the sign-in. A test answers for a page that still asks. */
    sign_in_look({ session_id }) {
      own(session_id);
      return { shows: 'signed_in', wall: null, is_same_page: false };
    },
    async act({ session_id, once, address, again }) {
      const session = own(session_id);
      if (session.hands !== 'agent') throw new FaultError('state', 'A person has the keyboard');
      const before = again ? undefined : session.written.get(once);
      if (before !== undefined) return before;
      session.steps += 1;
      const done = { outcome: 'done' as const, url: `${address}#written`, step: session.steps };
      session.written.set(once, done);
      await broker.step(session_id, { n: session.steps, what: 'press', address: done.url, once });
      return done;
    },
    frame({ session_id }) {
      if (own(session_id).hands === 'person') throw new FaultError('state', 'A person has the keyboard');
      return pictureNow();
    },
    session_hands({ session_id, hands }) {
      own(session_id).hands = hands;
      return {};
    },
    session_close({ session_id }) {
      own(session_id);
      if (settings.closes) aside(close(session_id));
      return {};
    },
    live_start({ session_id }) {
      own(session_id);
      lives.add(session_id);
      aside(broker.show(session_id));
      return {};
    },
    live_stop({ session_id }) {
      lives.delete(session_id);
      return {};
    },
    live_input({ session_id }) {
      if (own(session_id).hands !== 'person')
        throw new FaultError('state', 'The keys are not a person’s now');
      return {};
    },
    recording_read({ offset }) {
      const film = Buffer.from('a short film');
      return {
        base64: film.subarray(offset).toString('base64'),
        size_bytes: film.length,
        content_type: 'video/webm',
        is_last: true,
      };
    },
    vault_set: () => ({}),
    vault_remove: () => ({}),
    profile_reset: () => ({}),
    recording_delete: () => ({}),
    update: () => ({}),
    revoked() {
      sessions.clear();
      return {};
    },
  };

  const pictureNow = () => ({
    url: 'https://example.com/',
    at: now(),
    width: 1,
    height: 1,
    content_type: 'image/png' as const,
    base64: picture,
  });

  const heldSessions = (): HeldSession[] => [
    ...[...sessions].map(([session_id, { open, cookies_changed }]) => ({
      session_id,
      org_id: open.org_id,
      state: 'live' as const,
      cookies_changed,
    })),
    ...crashed,
  ];

  const handlers = Object.fromEntries(
    Object.keys(answers).map((name) => [
      name,
      (args: never, id: string) => {
        asked.push({ name, args } as never);
        return (answers[name as BrokerAskName] as (args: never, id: string) => unknown)(args, id);
      },
    ]),
  ) as unknown as Handlers<BrokerAsks>;

  const link = createMachineLink({
    dialer,
    origin: options.origin,
    open(url, protocol, events) {
      if (isCut) {
        queueMicrotask(() => events.closed(1006));
        return { send: () => {}, close: () => {} };
      }
      const socket = openWithWs(url, protocol, events);
      cutSocket = () => {
        socket.close(1000, 'cut');
        events.closed(1006);
      };
      return socket;
    },
    identity,
    sealing_key: sealing.public_key,
    about: () => ({
      image_kind: 'container',
      version: '1.0.0',
      release_digest: null,
      release_key_id: null,
      signature_ok: null,
      installed_at: null,
      last_update: null,
      health: {},
      ...room(),
      ...options.about,
    }),
    sessions: heldSessions,
    holds: () => holds,
    enroll_code: options.enroll_code,
    handlers,
    clock,
    newId: options.newId,
    random: () => 0.5,
    onState(state) {
      states.push(state);
      if (state.is === 'up') {
        welcome = state.welcome;
        const offered = state.welcome.pass_keys;
        passKeys = passKeys.length === 0 ? offered : trustPassKeys(passKeys, offered).trusted;
        crashed.length = 0;
        for (const id of state.welcome.close_sessions) if (settings.closes) aside(close(id));
      }
    },
    onError: (error) => faults.push(error),
  });
  let running: Promise<LinkState> | null = null;

  const broker = {
    identity,
    sealing,
    settings,
    /** Everything that the platform asked, in its order, the beats too. */
    asked,
    askedFor: <Name extends BrokerAskName>(name: Name): ArgsOf<BrokerAsks, Name>[] =>
      asked.filter((one) => one.name === name).map(({ args }) => args as ArgsOf<BrokerAsks, Name>),
    sessions,
    /** The states of the connection. The last one is that of now. */
    states,
    /** What went wrong on this side: a refused report, a message that is none. */
    faults,
    /** The newest welcome. */
    get welcome(): Welcome | null {
      return welcome;
    },
    get isUp(): boolean {
      return states.at(-1)?.is === 'up';
    },

    /** Dials in, and again after each drop. Resolves with the end. */
    run(): Promise<LinkState> {
      running ??= link.run();
      return running;
    },
    async stop(): Promise<void> {
      link.stop();
      await running;
    },
    /** The network fails. It dials again, and gets through unless it is kept away. */
    drop({ stays_away = false } = {}): void {
      isCut = stays_away;
      cutSocket();
    },
    /** The network is back for the next try. */
    restore(): void {
      isCut = false;
    },

    /** Another answer than its own. */
    on<Name extends BrokerAskName>(name: Name, handler: Handler<Name>): void {
      answers[name] = handler as never;
    },
    /** Any report, as the protocol names it. */
    report: <Name extends ApiAskName>(name: Name, args: ArgsTo<ApiAsks, Name>, given: { id?: string } = {}) =>
      link.report(name, args, given),

    /** One line of the action log. */
    step(
      session_id: string,
      line: { [Key in keyof SentLine]?: SentLine[Key] | undefined } & Pick<SentLine, 'n' | 'what'>,
      is_progress = true,
    ) {
      const whole = {
        at: now(),
        by: 'agent' as const,
        address: null,
        outcome: 'done' as const,
        reason: null,
        element: null,
        once: null,
        frame: null,
        ...line,
      };
      return link.report('step', { session_id, line: whole as SentLine, is_progress });
    },
    /** The browser is gone, and with it what the site changed. */
    crash(session_id: string): Promise<unknown> {
      const { cookies_changed } = own(session_id);
      sessions.delete(session_id);
      return link.report('session_failed', {
        session_id,
        reason: 'crashed',
        detail: 'The browser crashed',
        cookies_changed,
      });
    },
    /** It crashes and the machine can tell only in its next dial-in. */
    crashSilently(session_id: string): void {
      const { open, cookies_changed } = own(session_id);
      sessions.delete(session_id);
      crashed.push({ session_id, org_id: open.org_id, state: 'crashed', cookies_changed });
    },
    close,
    /** Sends one picture to the live view of the session. */
    show(session_id: string) {
      frames += 1;
      return link.ask('live_frame', { live_id: session_id, session_id, n: frames, ...pictureNow() });
    },
    lives,
  };
  return broker;
}
export type FakeBroker = ReturnType<typeof createFakeBroker>;
